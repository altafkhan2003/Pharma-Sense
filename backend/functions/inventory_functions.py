"""Medicine catalogue, batch stock, and movement history."""
import sqlite3

from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .errors import ConflictError, InsufficientStockError, InvalidDataError, RecordNotFound
from .records import date_bounds, day, dto, page, rows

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

MEDICINES = f"""
    SELECT m.*, COALESCE(stock.packs, 0) AS quantity_on_hand,
           CASE WHEN stock.packs > 0 AND stock.packs < m.minimum_stock THEN 1 ELSE 0 END AS is_low_stock,
           CASE WHEN b.expiry_date BETWEEN date('now','localtime') AND date('now','localtime','+{EXPIRY_SOON_DAYS} days')
                  THEN 1 ELSE 0 END AS is_expiring_soon,
           CASE WHEN COALESCE(stock.packs, 0) = 0 THEN 1 ELSE 0 END AS is_out_of_stock,
           COALESCE(stock.units, 0) AS stock_in_base_units,
           b.batch_number, b.expiry_date,
           CASE WHEN COALESCE(stock.packs, 0) = 0 AND b.expiry_date < date('now','localtime') THEN 'expired'
                WHEN COALESCE(stock.packs, 0) = 0 THEN 'out_of_stock'
                WHEN stock.packs < m.minimum_stock THEN 'low_stock'
                WHEN b.expiry_date <= date('now','localtime','+{EXPIRY_SOON_DAYS} days') THEN 'expiring_soon'
                ELSE 'in_stock' END AS status
    FROM medicines AS m
    LEFT JOIN (
        SELECT medicine_id,
               SUM(CASE WHEN expiry_date >= date('now','localtime') THEN quantity_on_hand ELSE 0 END) AS packs,
               SUM(CASE WHEN expiry_date >= date('now','localtime') THEN stock_in_base_units ELSE 0 END) AS units
        FROM medicine_batches GROUP BY medicine_id
    ) AS stock ON stock.medicine_id = m.id
    LEFT JOIN medicine_batches AS b ON b.id = (
        SELECT id FROM medicine_batches
        WHERE medicine_id = m.id AND quantity_on_hand > 0
        ORDER BY expiry_date < date('now','localtime'), expiry_date, id LIMIT 1
    )
"""

def list_medicines(filters, number, size):
    status = filters.get("status", "all")
    query = f"""
        SELECT * FROM ({MEDICINES})
        WHERE (? OR is_active = 1) AND (? IS NULL OR category = ?)
          AND CASE ? WHEN 'all' THEN 1 WHEN 'out_of_stock' THEN is_out_of_stock
                           WHEN 'low_stock' THEN is_low_stock WHEN 'expiring_soon' THEN is_expiring_soon
                           ELSE status = ? END
          AND (name LIKE ? OR brand LIKE ? OR sku LIKE ?)
        ORDER BY name COLLATE NOCASE, id
    """
    text = f"%{filters.get('q', '')}%"
    category = filters.get("category")
    conn = get_db_connection()
    result = page(conn, query, (filters.get("includeInactive", False), category, category, status, status, text, text, text), number, size)
    return {**result, "summary": inventory_summary(conn)}


def inventory_summary(connection):
    counts = connection.execute(f"""
        SELECT COUNT(*), COALESCE(SUM(is_low_stock), 0), COALESCE(SUM(is_expiring_soon), 0),
               COALESCE(SUM(is_out_of_stock), 0)
        FROM ({MEDICINES}) WHERE is_active = 1
    """).fetchone()
    return dict(zip(("totalMedicines", "lowStockCount", "expiringSoonCount", "outOfStockCount"), counts))


def list_sale_catalogue(query, number, size):
    text = f"%{query}%"
    return page(get_db_connection(), f"""
        SELECT id, name, sku, brand, unit, quantity_on_hand, selling_price, gst_rate, status FROM ({MEDICINES})
        WHERE is_active = 1 AND quantity_on_hand > 0 AND (name LIKE ? OR brand LIKE ? OR sku LIKE ?)
        ORDER BY name COLLATE NOCASE, id
    """, (text, text, text), number, size)


def list_order_catalogue(query, number, size):
    text = f"%{query}%"
    return page(get_db_connection(), """
        SELECT id, name, sku, brand, unit FROM medicines WHERE is_active = 1 AND package_unit IS NOT NULL
          AND (name LIKE ? OR brand LIKE ? OR sku LIKE ?) ORDER BY name COLLATE NOCASE, id
    """, (text, text, text), number, size)


def get_medicine(medicine_id):
    return dto(get_db_connection().execute(f"SELECT * FROM ({MEDICINES}) WHERE id = ?", (medicine_id,)).fetchone())


def pack_size(medicine):
    return medicine["package_quantity"] or 1


def stock_movement(connection, batch_id, kind, delta, user_id, reference_type, reference_id, reason=None, *, created_at=None):
    connection.execute("""
        INSERT INTO stock_movements (medicine_batch_id, movement_type, quantity_change,
            performed_by_user_id, reference_type, reference_id, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now', 'localtime')))
    """, (batch_id, kind, delta, user_id, reference_type, reference_id, reason, created_at))


def require_medicine(connection, medicine_id, active=True):
    row = connection.execute("SELECT * FROM medicines WHERE id = ?", (medicine_id,)).fetchone()
    if row is None or (active and not row["is_active"]):
        raise RecordNotFound("Medicine not found or inactive.")
    return row


def insert_batch(connection, medicine, payload, user_id, *, opened_on=None):
    # The demo seeder can simulate stock that was opened before it expired.
    opening_day = opened_on.isoformat() if opened_on else day()
    opened_at = f"{opening_day} 00:00:00" if opened_on else None
    packs, units = payload["quantityOnHand"], payload["stockInBaseUnits"]
    if packs and not medicine["package_unit"]:
        raise InvalidDataError("Set the package unit before adding stock.")
    if packs and payload["expiryDate"] < opening_day:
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
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now', 'localtime')))
        """, (medicine["id"], payload["batchNumber"], payload["expiryDate"], packs, units,
              payload.get("purchasePrice"), payload.get("purchasePricePerPack"), payload.get("mrp"), supplier_id, opened_at))
    except sqlite3.IntegrityError as error:
        if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
            raise
        raise ConflictError("This batch number and expiry already exist for the medicine.") from error
    if units:
        stock_movement(
            connection, cursor.lastrowid, "opening", units, user_id, "medicine", medicine["id"],
            "Demo opening stock" if opened_on else None, created_at=opened_at,
        )
    return cursor.lastrowid


def create_medicine(payload, user_id):
    fields = tuple(CATALOGUE.values())
    with transaction() as connection:
        try:
            cursor = connection.execute(
                f"INSERT INTO medicines ({', '.join(fields)}) VALUES ({', '.join('?' for _ in fields)})",
                tuple(payload[key] for key in CATALOGUE),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("This SKU already exists.") from error
        medicine = require_medicine(connection, cursor.lastrowid)
        if payload.get("initialBatch"):
            insert_batch(connection, medicine, payload["initialBatch"], user_id)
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
        try:
            connection.execute(
                f"UPDATE medicines SET {', '.join(f'{field} = ?' for field in CATALOGUE.values())}, updated_at = datetime('now') WHERE id = ?",
                (*[payload[key] for key in CATALOGUE], medicine_id),
            )
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("This SKU already exists.") from error
        return get_medicine(medicine_id)


def deactivate_medicine(medicine_id, user_id):
    with transaction() as connection:
        return bool(connection.execute("UPDATE medicines SET is_active = 0 WHERE id = ?", (medicine_id,)).rowcount)


def list_medicine_batches(medicine_id):
    conn = get_db_connection()
    require_medicine(conn, medicine_id, active=False)
    return rows(conn.execute("SELECT * FROM medicine_batches WHERE medicine_id = ? ORDER BY expiry_date, id", (medicine_id,)))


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
               b.batch_number, b.expiry_date, b.quantity_on_hand,
               CAST(julianday(b.expiry_date) - julianday(date('now','localtime')) AS INTEGER) AS days_remaining
        FROM medicine_batches AS b JOIN medicines AS m ON m.id = b.medicine_id
        WHERE m.is_active = 1 AND b.quantity_on_hand > 0 AND
              (m.name LIKE ? OR m.brand LIKE ? OR b.batch_number LIKE ?)
    """
    flagged = f"""SELECT *, CASE WHEN days_remaining < 0 THEN 'expired'
                     WHEN days_remaining <= 7 THEN 'week'
                     WHEN days_remaining <= {EXPIRY_SOON_DAYS} THEN 'month' ELSE 'safe' END AS status
                  FROM ({source}) WHERE (? IS NULL OR days_remaining <= ?)"""
    args = (text, text, text, days, days)
    result = page(conn, f"""
        SELECT * FROM ({flagged}) WHERE (? = 'all' OR status = ? OR (? = 'expiring_soon' AND status IN ('week','month')))
        ORDER BY expiry_date, id
    """, (*args, status, status, status), number, size)
    counts = dict.fromkeys(("expired", "week", "month", "safe"), 0)
    counts.update(dict(conn.execute(f"SELECT status, COUNT(*) FROM ({flagged}) GROUP BY status", args)))
    expiring_medicines = conn.execute(
        f"SELECT COUNT(DISTINCT medicine_id) FROM ({flagged}) WHERE status IN ('week','month')", args
    ).fetchone()[0]
    return {**result, "counts": counts, "expiringSoonMedicineCount": expiring_medicines}


def create_stock_adjustment(payload, user_id, operation_key):
    with transaction() as connection:
        return replayable_write(connection, user_id, operation_key, "adjustment", payload,
                                lambda: _create_stock_adjustment(connection, payload, user_id))


def _create_stock_adjustment(connection, payload, user_id):
    batch = connection.execute("SELECT * FROM medicine_batches WHERE id = ?", (payload["batchId"],)).fetchone()
    if batch is None:
        raise RecordNotFound("Batch not found.")
    medicine = require_medicine(connection, batch["medicine_id"])
    size = pack_size(medicine)
    if batch["stock_in_base_units"] != batch["quantity_on_hand"] * size:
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
    if delta > 0 and (batch["expiry_date"] < day() or not medicine["package_unit"]):
        raise InvalidDataError("Adding stock requires an unexpired batch and a configured pack unit.")
    if delta % size:
        raise InvalidDataError("Adjustments must be in whole packs.")
    connection.execute("""
        UPDATE medicine_batches SET stock_in_base_units = ?, quantity_on_hand = ?, updated_at = datetime('now')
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
          AND (? IS NULL OR date(s.created_at) >= ?) AND (? IS NULL OR date(s.created_at) <= ?)
        ORDER BY s.id DESC
    """, (medicine, medicine, batch, batch, kind, kind, start, start, end, end), number, size)
