"""Merge the pinned main-branch inventory into an existing PharmaSense store."""
from collections import Counter, defaultdict
from contextlib import closing, contextmanager
from datetime import date, timedelta
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
import sqlite3

from functions.inventory_functions import CATALOGUE, EXPIRY_SOON_DAYS, MAX_STOCK, insert_batch
from .business_time import business_date, register_calendar
from .migrations import check_schema, open_existing


SOURCE_SHA256 = "70c0b4d8d238a130e0b15b6d4207fd75909530fe99db952748ef3546b8626d02"
PACKAGE_FIELDS = ("package_unit", "base_unit", "package_quantity", "unit")
MEDICINE_FIELDS = (*CATALOGUE.values(), "is_active")
BATCH_FIELDS = ("quantity_on_hand", "stock_in_base_units", "mrp", "purchase_price",
                "purchase_price_per_pack", "supplier_id")


def inventory_counts(connection, today):
    medicines, active, missing_gst, missing_pack = connection.execute("""
        SELECT COUNT(*), COUNT(*) FILTER (WHERE is_active=1),
               COUNT(*) FILTER (WHERE gst_rate IS NULL),
               COUNT(*) FILTER (WHERE NULLIF(trim(package_unit),'') IS NULL)
        FROM medicines
    """).fetchone()
    batches, packs, expired, soon, later, missing_cost, missing_supplier, missing_mrp = connection.execute("""
        SELECT COUNT(*), COALESCE(SUM(quantity_on_hand),0),
               COUNT(*) FILTER (WHERE expiry_date < :today),
               COUNT(*) FILTER (WHERE expiry_date BETWEEN :today AND :soon),
               COUNT(*) FILTER (WHERE expiry_date > :soon),
               COUNT(*) FILTER (WHERE purchase_price_per_pack IS NULL AND purchase_price IS NULL),
               COUNT(*) FILTER (WHERE supplier_id IS NULL), COUNT(*) FILTER (WHERE mrp IS NULL)
        FROM medicine_batches
    """, {"today": today.isoformat(), "soon": (today + timedelta(days=EXPIRY_SOON_DAYS)).isoformat()}).fetchone()
    return {"medicines": medicines, "activeMedicines": active, "batches": batches, "packs": packs,
            "openingMovements": connection.execute("SELECT COUNT(*) FROM stock_movements WHERE movement_type='opening'").fetchone()[0],
            "expiry": {"expired": expired, "within30Days": soon, "later": later},
            "missing": {"gst": missing_gst, "packageUnit": missing_pack, "purchaseCost": missing_cost,
                        "supplier": missing_supplier, "mrp": missing_mrp}}


def check_integrity(connection):
    if [row[0] for row in connection.execute("PRAGMA integrity_check")] != ["ok"]:
        raise sqlite3.DatabaseError("SQLite integrity check failed.")
    if connection.execute("PRAGMA foreign_key_check").fetchone():
        raise sqlite3.DatabaseError("SQLite foreign-key check failed.")


def changes(source, target, fields):
    return {field: {"source": source[field], "target": target[field]}
            for field in fields if source[field] != target[field]}


def target_units(source, target, batch):
    packs, size = batch["quantity_on_hand"], source["package_quantity"]
    if not all(row[field] for row in (source, target) for field in ("package_unit", "base_unit")):
        raise ValueError("Incomplete source or target unit definition")
    if target["catalogue_only"]:
        raise ValueError("Target medicine is catalogue-only")
    if (type(packs) is not int or packs <= 0 or type(size) is not int or size <= 0
            or batch["stock_in_base_units"] != packs * size):
        raise ValueError("Source pack count does not reconcile to source base units")
    if source["package_unit"] != "bottle" and all(source[field] == target[field] for field in PACKAGE_FIELDS[:3]):
        units, converted = packs * size, False
    elif (source["package_unit"] == target["package_unit"] == "bottle"
            and source["base_unit"] in ("ml", "g") and source["unit"] == source["base_unit"]
            and target["base_unit"] == "bottle" and target["package_quantity"] == 1
            and target["unit"] == "bottle"
            and (" " + (target["description"] or "").casefold().strip()).endswith(
                f" {size} {source['base_unit']} per bottle")):
        units, converted = packs, True
    else:
        raise ValueError("Source packaging does not match target packaging or a verified sealed bottle conversion")
    if units > MAX_STOCK:
        raise ValueError("Target base-unit stock exceeds the supported range")
    return units, converted


def merge_catalogue(source, target, report):
    existing = {row["canonical_sku"]: row for row in target.execute(
        "SELECT *, lower(trim(sku)) AS canonical_sku FROM medicines"
    )}
    result = {}
    names = defaultdict(set)
    for row in existing.values():
        names[" ".join(row["name"].casefold().split())].add(row["sku"])
    for row in source.execute("SELECT *, lower(trim(sku)) AS canonical_sku FROM medicines ORDER BY id"):
        sku = row["sku"]
        names[" ".join(row["name"].casefold().split())].add(sku)
        current = existing.get(row["canonical_sku"])
        if current is None:
            columns = ", ".join(MEDICINE_FIELDS)
            placeholders = ", ".join("?" for _ in MEDICINE_FIELDS)
            cursor = target.execute(f"INSERT INTO medicines ({columns}, created_at) VALUES ({placeholders}, utc_now())",
                                    tuple(row[field] for field in MEDICINE_FIELDS))
            current = target.execute("SELECT * FROM medicines WHERE id=?", (cursor.lastrowid,)).fetchone()
            existing[row["canonical_sku"]] = current
            report["newSkus"].append(sku)
        else:
            report["overlappingSkus"] += 1
            difference = changes(row, current, PACKAGE_FIELDS)
            if difference:
                report["packageDifferences"].append({"sku": sku, "fields": difference})
        result[row["id"]] = row, current
    source_skus = {row["sku"] for row, _ in result.values()}
    report["sameNameDifferentSkus"] = [{"normalizedName": name, "skus": sorted(skus)}
                                      for name, skus in sorted(names.items()) if len(skus) > 1 and skus & source_skus]
    return result


def merge_batches(source, target, medicines, report):
    for batch in source.execute("SELECT * FROM medicine_batches ORDER BY id"):
        medicine, current = medicines[batch["medicine_id"]]
        identity = {"sku": medicine["sku"], "batchNumber": batch["batch_number"], "expiryDate": batch["expiry_date"]}
        existing = target.execute("""
            SELECT * FROM medicine_batches WHERE medicine_id=? AND lower(trim(batch_number))=lower(trim(?))
        """, (current["id"], batch["batch_number"])).fetchone()
        try:
            if date.fromisoformat(batch["expiry_date"]).isoformat() != batch["expiry_date"]:
                raise ValueError("Expiry date is not in ISO date format")
            if batch["supplier_id"] is not None:
                raise ValueError("Source supplier has no verified target mapping")
            units, converted = target_units(medicine, current, batch)
        except ValueError as error:
            report["heldBatches"].append({**identity, "reason": str(error)})
            if existing is not None:
                report["batchConflicts"].append({**identity, "reason": str(error)})
            continue

        expected = {field: batch[field] for field in BATCH_FIELDS}
        expected["stock_in_base_units"] = units
        if existing is not None:
            difference = changes({**expected, "expiry_date": batch["expiry_date"]}, existing, (*BATCH_FIELDS, "expiry_date"))
            if difference:
                report["batchConflicts"].append({**identity, "fields": difference})
            else:
                report["matchingBatchesSkipped"] += 1
            continue

        batch_id = insert_batch(target, current, {
            "batchNumber": batch["batch_number"], "expiryDate": batch["expiry_date"],
            "quantityOnHand": batch["quantity_on_hand"], "stockInBaseUnits": units,
            "mrp": batch["mrp"], "purchasePrice": batch["purchase_price"],
            "purchasePricePerPack": batch["purchase_price_per_pack"],
        }, None, imported_opening=True)
        stored = target.execute("SELECT * FROM medicine_batches WHERE id=?", (batch_id,)).fetchone()
        openings = target.execute("""
            SELECT quantity_change, reference_type, reference_id FROM stock_movements
            WHERE medicine_batch_id=? AND movement_type='opening'
        """, (batch_id,)).fetchall()
        if (stored["medicine_id"] != current["id"] or stored["batch_number"] != batch["batch_number"]
                or stored["expiry_date"] != batch["expiry_date"] or changes(expected, stored, BATCH_FIELDS) or
                [tuple(row) for row in openings] != [(units, "medicine", current["id"])]):
            raise sqlite3.DatabaseError(f"Opening stock did not reconcile for {medicine['sku']}.")
        report["importedBatches"].append({**identity, "packs": batch["quantity_on_hand"],
                                         "baseUnit": current["base_unit"], "baseUnits": units,
                                         "sealedBottleConversion": converted})


@contextmanager
def open_verified_source(path):
    contents = path.read_bytes()
    if sha256(contents).hexdigest() != SOURCE_SHA256:
        raise ValueError("Source does not match the pinned main-branch inventory database.")
    # Read exactly the approved bytes. SQLite journals and later path replacements
    # beside the supplied file cannot change what the import sees.
    with TemporaryDirectory(prefix="pharmasense-verified-inventory-") as directory:
        staged = Path(directory) / "inventory.sqlite3"
        staged.write_bytes(contents)
        with closing(sqlite3.connect(staged.as_uri() + "?mode=ro&immutable=1", uri=True)) as source:
            yield source


def import_main_inventory(source_path, target_path, *, apply=False):
    source_path, target_path = source_path.resolve(strict=True), target_path.resolve(strict=True)
    if source_path.samefile(target_path):
        raise ValueError("Source and target must be different files.")
    today = business_date()
    with (open_verified_source(source_path) as source,
          closing(open_existing(target_path)) as target, target):
        source.row_factory = target.row_factory = sqlite3.Row
        register_calendar(target)
        target.execute("PRAGMA foreign_keys=ON")
        target.execute("PRAGMA busy_timeout=5000")
        check_schema(target)
        target.execute("BEGIN IMMEDIATE")
        report = {"mode": "apply" if apply else "dry-run", "asOf": today.isoformat(),
                  "sourceSha256": SOURCE_SHA256, "source": inventory_counts(source, today),
                  "targetBefore": inventory_counts(target, today), "overlappingSkus": 0,
                  "newSkus": [], "packageDifferences": [], "sameNameDifferentSkus": [],
                  "heldBatches": [], "batchConflicts": [], "matchingBatchesSkipped": 0,
                  "importedBatches": []}
        medicines = merge_catalogue(source, target, report)
        merge_batches(source, target, medicines, report)
        report["targetAfter"] = inventory_counts(target, today)
        totals = Counter()
        for batch in report["importedBatches"]:
            totals[batch["baseUnit"]] += batch["baseUnits"]
        report["importedBaseUnitsByUnit"] = dict(totals)
        check_integrity(target)
        if not apply:
            target.rollback()
    return report
