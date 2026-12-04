"""Convert the extended fictional catalogue into a separate, current demo store."""
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
import sqlite3
from tempfile import TemporaryDirectory

from functions.inventory_functions import insert_batch, stock_movement
from .initialize import initialize
from .business_time import business_date, register_calendar
from .migrations import open_existing


def import_extended_demo(destination: Path, source: Path):
    if destination.exists():
        raise FileExistsError(f"Demo store already exists: {destination}")
    if not source.is_file():
        raise FileNotFoundError(f"Extended demo source does not exist: {source}")
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with TemporaryDirectory(prefix=".pharmasense-demo-", dir=destination.parent) as folder:
        staged = Path(folder) / "demo.sqlite3"
        initialize(staged, None)
        with closing(open_existing(staged)) as conn:
            conn.row_factory = sqlite3.Row
            report = load_catalogue(conn, source)
        destination.hardlink_to(staged)
    return report


def load_catalogue(conn, source):
    register_calendar(conn)
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("ATTACH DATABASE ? AS legacy", (source.resolve().as_uri() + "?mode=ro",))
    report = {"missingGst": 0, "unpricedMedicines": 0, "missingPurchaseCost": 0,
              "missingSupplier": 0, "importedBatches": 0, "heldBatchSkus": [],
              "quantityBasis": "Source quantities are treated as pack counts where the pack type is known."}
    with conn:
        conn.execute("""
            INSERT INTO medicines (sku, name, brand, category, dosage_form, package_quantity, package_unit,
                base_unit, unit, hsn_code, gst_rate, selling_price, minimum_stock, description, is_active,
                loose_sale_allowed, unit_selling_price, catalogue_only, created_at)
            SELECT m.sku, m.name, m.brand, m.category, m.dosage_form,
                CASE WHEN r.package_unit = 'bottle' THEN 1 ELSE m.package_quantity END,
                r.package_unit, CASE WHEN r.package_unit = 'bottle' THEN 'bottle' ELSE r.base_unit END,
                COALESCE(r.package_unit, m.unit), m.hsn_code, m.gst_rate, COALESCE(m.selling_price, 0),
                COALESCE(m.minimum_stock, 0),
                CASE WHEN r.package_unit = 'bottle' THEN
                     TRIM(COALESCE(m.description || ' ', '') || m.package_quantity || ' ' || r.base_unit || ' per bottle')
                     ELSE m.description END,
                m.is_active, COALESCE(r.loose_sale_allowed = 'TRUE' AND r.unit_selling_price IS NOT NULL, 0),
                r.unit_selling_price, m.selling_price IS NULL, utc_now()
            FROM legacy.medicines m LEFT JOIN legacy.manufacturer_reference r ON r.sku = m.sku
        """)
        report["medicines"], report["missingGst"], report["unpricedMedicines"] = conn.execute("""
            SELECT COUNT(*), COUNT(*) - COUNT(gst_rate), SUM(catalogue_only) FROM medicines
        """).fetchone()
        batches = conn.execute("""
            SELECT m.*, b.batch_number, b.expiry_date, b.quantity_on_hand, b.purchase_price, b.mrp, b.supplier_id
            FROM legacy.medicine_batches b JOIN medicines m ON m.sku = b.medicine_sku ORDER BY m.sku, b.batch_number
        """)
        for batch in batches:
            report["missingPurchaseCost"] += batch["purchase_price"] is None
            # The source has no supplier directory. Preserve missing links as NULL.
            report["missingSupplier"] += 1
            if not batch["package_unit"] or batch["catalogue_only"]:
                report["heldBatchSkus"].append(batch["sku"])
                continue
            expiry = date.fromisoformat(batch["expiry_date"])
            opened_on = min(business_date(), expiry - timedelta(days=1))
            insert_batch(conn, batch, {
                "batchNumber": batch["batch_number"], "expiryDate": expiry.isoformat(),
                "quantityOnHand": batch["quantity_on_hand"], "mrp": batch["mrp"],
                "stockInBaseUnits": batch["quantity_on_hand"] * batch["package_quantity"],
                "purchasePricePerPack": batch["purchase_price"],
            }, None, opened_on=opened_on)
            report["importedBatches"] += 1
        counts = (report["medicines"], report["unpricedMedicines"],
                  report["importedBatches"], len(report["heldBatchSkus"]))
        if counts != (2060, 500, 1264, 296):
            raise ValueError(f"Unexpected catalogue counts {counts}. Select the 2,060-medicine extended demo file.")
        report["demoFixture"] = configure_demo_fixture(conn)
        if conn.execute("PRAGMA foreign_key_check").fetchone():
            raise sqlite3.DatabaseError("The demo import failed its foreign-key check.")
    return report


def configure_demo_fixture(conn):
    fixture = conn.execute("""
        SELECT m.id AS medicine_id, m.sku, m.name, b.id AS batch_id, b.batch_number, b.stock_in_base_units
        FROM medicines m JOIN medicine_batches b ON b.medicine_id = m.id
        WHERE m.package_unit = 'strip' AND m.package_quantity = 10
           AND m.base_unit = 'tablet' AND m.loose_sale_allowed = 1
        ORDER BY m.sku, b.id LIMIT 1
    """).fetchone()
    if fixture is None:
        raise ValueError("The extended demo source is missing its 10-tablet fixture.")
    supplier = conn.execute("""
        INSERT INTO suppliers (supplier_code, name, created_at) VALUES ('DEMO-SUPPLIER', 'Demo Supplier (Fictional)', utc_now())
    """).lastrowid
    conn.execute("""
        UPDATE medicines SET gst_rate = 0, selling_price = 100, unit_selling_price = 10 WHERE id = ?
    """, (fixture["medicine_id"],))
    conn.execute("""
        UPDATE medicine_batches SET quantity_on_hand = 1, stock_in_base_units = 10, supplier_id = ?,
            purchase_price_per_pack = 60, mrp = 100, expiry_date = ? WHERE id = ?
    """, (supplier, (business_date() + timedelta(days=365)).isoformat(), fixture["batch_id"]))
    delta = 10 - fixture["stock_in_base_units"]
    if delta:
        stock_movement(conn, fixture["batch_id"], "adjustment", delta, None, "medicine",
                       fixture["medicine_id"], "Fictional 10-tablet demo fixture")
    return {key: fixture[key] for key in ("sku", "name", "batch_number")}
