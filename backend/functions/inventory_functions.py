"""Medicine catalogue, batch stock, and movement history."""
import sqlite3

from .write_operations import replayable_write
from database.business_time import business_midnight
from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import ConflictError, DomainConflict, InsufficientStockError, InvalidDataError, RecordNotFound
from .medicine_identity import catalogue_identity_match
from .records import date_bounds, day, dto, match_filter, match_rank, page, rows, search_page

MAX_STOCK = 2_147_483_647
EXPIRY_SOON_DAYS = 30

CATALOGUE = {
    "sku": "sku", "name": "name", "brand": "brand", "category": "category",
    "dosageForm": "dosage_form", "packageQuantity": "package_quantity",
    "packageUnit": "package_unit", "baseUnit": "base_unit", "unit": "unit",
    "hsnCode": "hsn_code", "gstRate": "gst_rate", "sellingPrice": "selling_price",
    "minimumStock": "minimum_stock", "description": "description",
    "looseSaleAllowed": "loose_sale_allowed", "unitSellingPrice": "unit_selling_price",
}

SELLABLE = """m.catalogue_only = 0 AND (COALESCE(stock.packs, 0) > 0 OR
    (m.loose_sale_allowed AND m.unit_selling_price IS NOT NULL AND COALESCE(stock.units, 0) > 0))"""

MEDICINE_PROJECTION = f"""
    SELECT m.*, identity.strength, identity.active_ingredient, identity.barcode,
           COALESCE(stock.packs, 0) AS quantity_on_hand,
           CASE WHEN COALESCE(stock.packs, 0) < m.minimum_stock AND ({SELLABLE})
                THEN 1 ELSE 0 END AS is_low_stock,
           CASE WHEN b.expiry_date BETWEEN business_day() AND date(business_day(), '+{EXPIRY_SOON_DAYS} days')
                  THEN 1 ELSE 0 END AS is_expiring_soon,
           NOT ({SELLABLE}) AS is_out_of_stock,
           COALESCE(stock.units, 0) AS stock_in_base_units,
           COALESCE(stock.units - stock.packs * COALESCE(NULLIF(m.package_quantity, 0), 1), 0) AS loose_quantity,
           b.batch_number, b.expiry_date,
           CASE WHEN NOT ({SELLABLE}) AND b.expiry_date < business_day() THEN 'expired'
                WHEN NOT ({SELLABLE}) THEN 'out_of_stock'
                WHEN stock.packs < m.minimum_stock THEN 'low_stock'
                WHEN b.expiry_date <= date(business_day(), '+{EXPIRY_SOON_DAYS} days') THEN 'expiring_soon'
                ELSE 'in_stock' END AS status
    FROM candidates AS m
    LEFT JOIN medicine_identities identity ON identity.medicine_id = m.id
    LEFT JOIN (
        SELECT medicine_id, SUM(quantity_on_hand) AS packs, SUM(stock_in_base_units) AS units
        FROM medicine_batches WHERE quality_status = 'available' AND expiry_date >= business_day() AND medicine_id IN (SELECT id FROM candidates) GROUP BY medicine_id
    ) AS stock ON stock.medicine_id = m.id
    LEFT JOIN medicine_batches AS b ON b.id = COALESCE(
        (SELECT id FROM medicine_batches WHERE medicine_id = m.id AND quality_status = 'available' AND stock_in_base_units > 0
         AND expiry_date >= business_day() ORDER BY expiry_date, id LIMIT 1),
        (SELECT id FROM medicine_batches WHERE medicine_id = m.id AND quality_status = 'available' AND stock_in_base_units > 0
         ORDER BY expiry_date, id LIMIT 1)
    )
"""

def list_medicines(filters, number, size):
    status = filters.get("status", "all")
    text = f"%{filters.get('q', '')}%"
    args = {"inactive": filters.get("includeInactive", False), "status": status,
            "category": filters.get("category"), "text": text}
    candidates = """
        SELECT * FROM medicines
        WHERE (:inactive OR is_active = 1 OR :status = 'archived') AND (:category IS NULL OR category = :category)
          AND (name LIKE :text OR brand LIKE :text OR sku LIKE :text)
    """
    conn = get_db_connection()
    ordering = "ORDER BY name COLLATE NOCASE, id"
    if status in ("all", "archived"):
        if status == "archived":
            candidates += " AND NOT is_active"
        total = conn.execute(f"SELECT COUNT(*) FROM ({candidates})", args).fetchone()[0]
        items = rows(conn.execute(f"""
            WITH candidates AS MATERIALIZED ({candidates} {ordering} LIMIT :size OFFSET :offset)
            {MEDICINE_PROJECTION} {ordering}
        """, {**args, "size": size, "offset": (number - 1) * size}))
        result = {"items": items, "total": total}
    else:
        state = {"out_of_stock": "is_out_of_stock", "in_stock": "NOT is_out_of_stock",
                 "low_stock": "is_low_stock", "expiring_soon": "is_expiring_soon"}.get(status, "status = :status")
        result = page(conn, f"""
            WITH candidates AS MATERIALIZED ({candidates})
            SELECT * FROM ({MEDICINE_PROJECTION}) WHERE {state} {ordering}
        """, args, number, size)
    return {**result, "summary": inventory_summary(conn)}


def inventory_summary(connection):
    counts = connection.execute(f"""
        SELECT COUNT(*), COUNT(*) FILTER (WHERE stock.packs < m.minimum_stock AND ({SELLABLE})),
               COUNT(*) FILTER (WHERE stock.next_expiry <= date(business_day(), '+{EXPIRY_SOON_DAYS} days')),
               COUNT(*) FILTER (WHERE NOT ({SELLABLE})), COUNT(*) FILTER (WHERE ({SELLABLE}))
        FROM medicines m
        LEFT JOIN (
            SELECT medicine_id, SUM(quantity_on_hand) AS packs, SUM(stock_in_base_units) AS units,
                   MIN(expiry_date) FILTER (WHERE stock_in_base_units > 0) AS next_expiry
            FROM medicine_batches WHERE quality_status = 'available' AND expiry_date >= business_day() GROUP BY medicine_id
        ) stock ON stock.medicine_id = m.id
        WHERE m.is_active = 1
    """).fetchone()
    return dict(zip(("totalMedicines", "lowStockCount", "expiringSoonCount", "outOfStockCount", "inStockCount"), counts))


def list_medicine_name_matches(query, number, size):
    if not query:
        return {"items": [], "total": 0}
    return search_page(get_db_connection(), "SELECT * FROM medicines", "1", ("name",), query, number, size)


def list_medicine_brands(query):
    return [row[0] for row in get_db_connection().execute("""
        SELECT MIN(trim(brand)) AS label FROM medicines
        WHERE is_active = 1 AND NULLIF(trim(brand), '') IS NOT NULL
          AND instr(lower(trim(brand)), lower(:query)) > 0
        GROUP BY trim(brand) COLLATE NOCASE
        ORDER BY instr(lower(label), lower(:query)), label COLLATE NOCASE LIMIT 8
    """, {"query": query})]


def list_sale_catalogue(query, number, size, *, include_unavailable=False):
    conn = get_db_connection()
    barcode_only, medicine_id = catalogue_identity_match(conn, query)
    fields = ("name", "sku", "brand", "strength", "active_ingredient")
    source_fields = ("m.name", "m.sku", "m.brand", "identity.strength", "identity.active_ingredient")
    sql = f"""
        WITH candidates AS MATERIALIZED (
            SELECT m.* FROM medicines m LEFT JOIN medicine_identities identity ON identity.medicine_id = m.id
            WHERE m.is_active = 1 AND
                ((:barcode_only AND m.id = :medicine_id) OR (NOT :barcode_only AND {match_filter(*source_fields)}))
                AND (:include_unavailable OR m.gst_rate BETWEEN 0 AND 100)
        )
        SELECT id, name, sku, brand, unit, package_unit, package_quantity, base_unit, quantity_on_hand,
               stock_in_base_units, loose_quantity, loose_sale_allowed, unit_selling_price, dosage_form,
               selling_price, gst_rate, status, is_active, is_out_of_stock, strength, active_ingredient, barcode
        FROM ({MEDICINE_PROJECTION})
        WHERE :include_unavailable OR is_out_of_stock = 0
        ORDER BY {match_rank(*fields)}, name COLLATE NOCASE, id
    """
    return page(conn, sql, {"search": query, "include_unavailable": include_unavailable,
                           "barcode_only": barcode_only, "medicine_id": medicine_id}, number, size)


def list_order_catalogue(query, number, size):
    conn = get_db_connection()
    barcode_only, medicine_id = catalogue_identity_match(conn, query)
    source = """
        SELECT m.id, m.name, m.sku, m.brand, m.unit, m.package_unit, m.package_quantity, m.base_unit,
               m.dosage_form, m.is_active, m.catalogue_only, identity.strength, identity.active_ingredient, identity.barcode
        FROM medicines m LEFT JOIN medicine_identities identity ON identity.medicine_id = m.id
    """
    available = "is_active = 1 AND package_unit IS NOT NULL AND catalogue_only = 0"
    if barcode_only:
        return page(conn, f"SELECT * FROM ({source}) WHERE id = ? AND {available}", (medicine_id,), number, size)
    return search_page(conn, source, available, ("name", "sku", "brand", "strength", "active_ingredient"),
                       query, number, size)


def get_medicine(medicine_id):
    return dto(get_db_connection().execute(f"""
        WITH candidates AS MATERIALIZED (SELECT * FROM medicines WHERE id = ?)
        {MEDICINE_PROJECTION}
    """, (medicine_id,)).fetchone())


def pack_size(medicine):
    return medicine["package_quantity"] or 1


def stock_movement(connection, batch_id, kind, delta, user_id, reference_type, reference_id, reason=None, *, created_at=None):
    connection.execute("""
        INSERT INTO stock_movements (medicine_batch_id, movement_type, quantity_change,
            performed_by_user_id, reference_type, reference_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, utc_now()))
    """, (batch_id, kind, delta, user_id, reference_type, reference_id, reason, created_at))


def require_medicine(connection, medicine_id, active=True):
    row = connection.execute("SELECT * FROM medicines WHERE id = ?", (medicine_id,)).fetchone()
    if row is None or (active and not row["is_active"]):
        raise RecordNotFound("Medicine not found or inactive.")
    return row


def insert_batch(connection, medicine, payload, user_id, *, opened_on=None, imported_opening=False):
    # The demo seeder can simulate stock that was opened before it expired.
    opening_day = opened_on.isoformat() if opened_on else day()
    opened_at = business_midnight(opened_on) if opened_on else None
    packs, units = payload["quantityOnHand"], payload["stockInBaseUnits"]
    if packs and (not medicine["package_unit"] or medicine["catalogue_only"]):
        raise InvalidDataError("Set the package unit before adding stock.")
    if packs and payload["expiryDate"] < opening_day and not imported_opening:
        raise InvalidDataError("Opening stock cannot have an expired batch.")
    if not 0 <= units <= MAX_STOCK or packs * pack_size(medicine) != units:
        raise InvalidDataError("Opening stock must contain whole packs with matching base units.")
    supplier_id = payload.get("supplierId")
    if supplier_id is not None and connection.execute("SELECT 1 FROM suppliers WHERE id = ?", (supplier_id,)).fetchone() is None:
        raise RecordNotFound("Supplier not found.")
    try:
        cursor = connection.execute("""
            INSERT INTO medicine_batches (medicine_id, batch_number, expiry_date, quantity_on_hand,
               stock_in_base_units, purchase_price, purchase_price_per_pack, mrp, supplier_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, utc_now()))
        """, (medicine["id"], payload["batchNumber"], payload["expiryDate"], packs, units,
              payload.get("purchasePrice"), payload.get("purchasePricePerPack"), payload.get("mrp"), supplier_id, opened_at))
    except sqlite3.IntegrityError as error:
        if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
            raise
        raise ConflictError("This batch number already exists for the medicine.") from error
    if units:
        reason = "Opening stock imported from main" if imported_opening else None
        if opened_on and not reason:
            reason = "Demo opening stock"
        stock_movement(
            connection, cursor.lastrowid, "opening", units, user_id, "medicine", medicine["id"],
            reason, created_at=opened_at,
        )
    return cursor.lastrowid


def catalogue_summary(medicine):
    return {field: medicine[field] for field in (
        "is_active", "package_quantity", "gst_rate", "selling_price",
        "minimum_stock", "loose_sale_allowed", "unit_selling_price",
    )}


def create_medicine(payload, user_id):
    fields = tuple(CATALOGUE.values())
    with transaction() as connection:
        try:
            cursor = connection.execute(
                f"INSERT INTO medicines ({', '.join(fields)}, created_at) VALUES ({', '.join('?' for _ in fields)}, utc_now())",
                tuple(payload[key] for key in CATALOGUE),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("This SKU already exists.") from error
        medicine = require_medicine(connection, cursor.lastrowid)
        if payload.get("initialBatch"):
            insert_batch(connection, medicine, payload["initialBatch"], user_id)
        record_event(connection, user_id, "catalogue.created", "medicine", medicine["id"],
                     after=catalogue_summary(medicine))
        return get_medicine(medicine["id"])


def update_medicine(medicine_id, payload, user_id):
    with transaction() as connection:
        current = require_medicine(connection, medicine_id, active=False)
        changed_pack = any(payload[key] != current[CATALOGUE[key]] for key in ("packageQuantity", "packageUnit", "baseUnit"))
        recorded_stock = connection.execute("""
            SELECT 1 FROM medicine_batches AS b WHERE medicine_id = ?
                AND (b.stock_in_base_units > 0 OR EXISTS (
                    SELECT 1 FROM stock_movements WHERE medicine_batch_id = b.id
                ))
            LIMIT 1
        """, (medicine_id,)).fetchone()
        if changed_pack and recorded_stock:
            raise ConflictError("Package units cannot change once stock has been recorded.")
        if changed_pack and connection.execute("""
            SELECT 1 FROM medicine_identities WHERE medicine_id = ? AND barcode IS NOT NULL
        """, (medicine_id,)).fetchone():
            raise ConflictError("Remove the reviewed barcode before changing its pack definition.")
        try:
            connection.execute(
                f"UPDATE medicines SET {', '.join(f'{field} = ?' for field in CATALOGUE.values())}, updated_at = utc_now() WHERE id = ?",
                (*[payload[key] for key in CATALOGUE], medicine_id),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("This SKU already exists.") from error
        changed = [key for key, field in CATALOGUE.items() if current[field] != payload[key]]
        if changed:
            updated = require_medicine(connection, medicine_id, active=False)
            record_event(connection, user_id, "catalogue.updated", "medicine", medicine_id,
                         before=catalogue_summary(current),
                         after={**catalogue_summary(updated), "changedFields": changed})
        return get_medicine(medicine_id)


def archive_dependencies(connection, medicine_id):
    stock = connection.execute("""
        SELECT COALESCE(SUM(MAX(stock_in_base_units, 0)), 0), COUNT(*)
        FROM medicine_batches WHERE medicine_id = ?
            AND (stock_in_base_units > 0 OR quantity_on_hand > 0)
    """, (medicine_id,)).fetchone()
    pending = rows(connection.execute("""
        SELECT o.id, o.order_number, i.quantity_ordered - i.quantity_received AS outstanding_packs
        FROM purchase_order_items i JOIN purchase_orders o ON o.id = i.purchase_order_id
        WHERE i.medicine_id = ? AND o.status NOT IN ('received', 'short_closed', 'cancelled')
            AND i.quantity_received < i.quantity_ordered ORDER BY o.id
    """, (medicine_id,)))
    return {"baseUnits": stock[0], "stockedBatches": stock[1], "openOrders": pending}


def deactivate_medicine(medicine_id, user_id=None):
    with transaction() as connection:
        current = require_medicine(connection, medicine_id, active=False)
        dependencies = archive_dependencies(connection, medicine_id)
        if dependencies["stockedBatches"] or dependencies["openOrders"]:
            raise DomainConflict("ARCHIVE_BLOCKED",
                                 f"Resolve stock in {dependencies['stockedBatches']} batch(es) and "
                                 f"{len(dependencies['openOrders'])} open purchase order line(s) before archiving.")
        if current["is_active"]:
            connection.execute("UPDATE medicines SET is_active = 0, updated_at = utc_now() WHERE id = ?", (medicine_id,))
            record_event(connection, user_id, "catalogue.archived", "medicine", medicine_id,
                         before={"active": True}, after={"active": False})


def reactivate_medicine(medicine_id, user_id=None):
    with transaction() as connection:
        current = require_medicine(connection, medicine_id, active=False)
        if not current["is_active"]:
            connection.execute("UPDATE medicines SET is_active = 1, updated_at = utc_now() WHERE id = ?", (medicine_id,))
            record_event(connection, user_id, "catalogue.reactivated", "medicine", medicine_id,
                         before={"active": False}, after={"active": True})
        return get_medicine(medicine_id)


def list_medicine_batches(medicine_id):
    conn = get_db_connection()
    require_medicine(conn, medicine_id, active=False)
    return rows(conn.execute("""
        SELECT b.*, p.id AS price_approval_id, p.source_reference AS price_source_reference,
               p.current_price_limit, quality.id AS quality_event_id, quality.hold_kind
        FROM medicine_batches b LEFT JOIN batch_quality_events quality ON quality.id = (
            SELECT id FROM batch_quality_events WHERE batch_id = b.id ORDER BY id DESC LIMIT 1
        ) LEFT JOIN lot_price_approvals p ON p.id = (
            SELECT id FROM lot_price_approvals WHERE batch_id = b.id ORDER BY id DESC LIMIT 1
        ) WHERE b.medicine_id = ? ORDER BY b.expiry_date, b.id
    """, (medicine_id,)))


def create_medicine_batch(medicine_id, payload, user_id):
    with transaction() as connection:
        batch_id = insert_batch(connection, require_medicine(connection, medicine_id), payload, user_id)
        return dto(connection.execute("SELECT * FROM medicine_batches WHERE id = ?", (batch_id,)).fetchone())


def list_expiry_alerts(filters, number, size):
    conn = get_db_connection()
    text = f"%{filters.get('q', '')}%"
    status = filters.get("status", "all")
    days = filters.get("days")
    source = """
        SELECT b.id, b.id AS batch_id, m.id AS medicine_id, m.name AS medicine_name, m.brand,
               b.batch_number, b.expiry_date, b.quantity_on_hand, b.stock_in_base_units, b.quality_status,
               b.stock_in_base_units % COALESCE(NULLIF(m.package_quantity, 0), 1) AS loose_quantity,
               m.package_unit, m.base_unit, supplier.name AS supplier_name,
               CAST(julianday(b.expiry_date) - julianday(business_day()) AS INTEGER) AS days_remaining
        FROM medicine_batches AS b JOIN medicines AS m ON m.id = b.medicine_id
        LEFT JOIN suppliers supplier ON supplier.id = b.supplier_id
        WHERE (b.quality_status = 'held' OR (m.is_active = 1 AND b.stock_in_base_units > 0)) AND
              (m.name LIKE ? OR m.brand LIKE ? OR b.batch_number LIKE ?)
    """
    flagged = f"""SELECT *, CASE WHEN quality_status = 'held' THEN 'held' WHEN days_remaining < 0 THEN 'expired'
                     WHEN days_remaining <= 7 THEN 'week'
                     WHEN days_remaining <= {EXPIRY_SOON_DAYS} THEN 'month' ELSE 'safe' END AS status
                  FROM ({source}) WHERE (? IS NULL OR days_remaining <= ?)"""
    args = (text, text, text, days, days)
    result = page(conn, f"""
        SELECT * FROM ({flagged}) WHERE (? = 'all' OR status = ? OR (? = 'expiring_soon' AND status IN ('week','month')))
        ORDER BY expiry_date, id
    """, (*args, status, status, status), number, size)
    counts = dict.fromkeys(("expired", "week", "month", "safe", "held"), 0)
    counts.update(dict(conn.execute(f"SELECT status, COUNT(*) FROM ({flagged}) GROUP BY status", args)))
    expiring_medicines = conn.execute(
        f"SELECT COUNT(DISTINCT medicine_id) FROM ({flagged}) WHERE status IN ('week','month')", args
    ).fetchone()[0]
    return {**result, "counts": counts, "expiringSoonMedicineCount": expiring_medicines}


def inventory_notifications():
    inventory = inventory_summary(get_db_connection())
    expiry = list_expiry_alerts({}, 1, 1)["counts"]
    return {"outOfStock": inventory["outOfStockCount"],
            "expiring": expiry["week"] + expiry["month"], "expired": expiry["expired"]}


def create_stock_adjustment(payload, user_id, operation_key):
    with transaction() as connection:
        return replayable_write(connection, user_id, operation_key, "adjustment", payload,
                                lambda: _create_stock_adjustment(connection, payload, user_id))


def _create_stock_adjustment(connection, payload, user_id):
    batch = connection.execute("SELECT * FROM medicine_batches WHERE id = ?", (payload["batchId"],)).fetchone()
    if batch is None:
        raise RecordNotFound("Batch not found.")
    if batch["quality_status"] != "available":
        raise DomainConflict("BATCH_QUALITY_BLOCKED", "Use the batch quality workflow for held or disposed stock.")
    medicine = require_medicine(connection, batch["medicine_id"])
    size = pack_size(medicine)
    if batch["stock_in_base_units"] // size != batch["quantity_on_hand"]:
        raise ConflictError("The batch has inconsistent pack and base-unit quantities.")
    if "quantityChangePacks" in payload:
        delta = payload["quantityChangePacks"] * size
    else:
        delta = payload["quantityChangeBaseUnits"]
    units = batch["stock_in_base_units"] + delta
    if units < 0:
        raise InsufficientStockError("This adjustment would make stock negative.")
    if units > MAX_STOCK:
        raise InvalidDataError("The adjustment exceeds the maximum supported batch quantity.")
    if delta > 0 and (batch["expiry_date"] < day() or not medicine["package_unit"] or medicine["catalogue_only"]):
        raise InvalidDataError("Adding stock requires an unexpired batch and a configured pack unit.")
    if delta % size and not (medicine["loose_sale_allowed"] or batch["stock_in_base_units"] % size):
        raise InvalidDataError("Base-unit adjustments require a medicine configured for loose sales or an opened batch.")
    connection.execute("""
        UPDATE medicine_batches SET stock_in_base_units = ?, quantity_on_hand = ?, updated_at = utc_now()
        WHERE id = ?
    """, (units, units // size, batch["id"]))
    stock_movement(connection, batch["id"], "adjustment", delta, user_id,
                   payload.get("referenceType"), payload.get("referenceId"), payload["reason"])
    return dto(connection.execute("SELECT * FROM medicine_batches WHERE id = ?", (batch["id"],)).fetchone())


def list_stock_movements(filters, number, size):
    start, end = date_bounds(filters)
    medicine, batch, kind = (filters.get(key) for key in ("medicineId", "batchId", "movementType"))
    return page(get_db_connection(), """
        SELECT s.*, m.id AS medicine_id, m.name AS medicine_name, b.batch_number, u.full_name AS performed_by,
               COALESCE(m.base_unit, m.package_unit, m.unit) AS unit,
               CASE WHEN s.reference_type = 'sale' THEN sale.invoice_number
                    WHEN s.reference_type IN ('purchase_order', 'purchase_receipt') THEN o.order_number END AS reference_number
        FROM stock_movements AS s JOIN medicine_batches AS b ON b.id = s.medicine_batch_id
        JOIN medicines AS m ON m.id = b.medicine_id LEFT JOIN users AS u ON u.id = s.performed_by_user_id
        LEFT JOIN sales AS sale ON s.reference_type = 'sale' AND sale.id = s.reference_id
        LEFT JOIN purchase_receipts AS r ON s.reference_type = 'purchase_receipt' AND r.id = s.reference_id
        LEFT JOIN purchase_orders AS o ON o.id = CASE WHEN s.reference_type = 'purchase_order'
                                                  THEN s.reference_id ELSE r.order_id END
        WHERE (? IS NULL OR m.id = ?) AND (? IS NULL OR b.id = ?) AND (? IS NULL OR s.movement_type = ?)
          AND (? IS NULL OR event_day(s.created_at) >= ?) AND (? IS NULL OR event_day(s.created_at) <= ?)
        ORDER BY s.id DESC
    """, (medicine, medicine, batch, batch, kind, kind, start, start, end, end), number, size)
