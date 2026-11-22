"""Supplier directory and purchasing balances."""
from database.db import get_db_connection, transaction
from .records import dto, next_number, page

FIELDS = {
    "name": "name", "contactPerson": "contact_person", "phone": "phone", "email": "email",
    "address": "address", "paymentTerms": "payment_terms", "categories": "categories",
    "gstin": "gstin", "status": "status", "followUpRequired": "follow_up_required",
}
SUPPLIERS = """
    SELECT s.*, MAX(o.order_date) AS last_order_date,
        COALESCE(SUM(CASE WHEN o.status != 'cancelled' THEN o.total_amount - o.amount_paid END),0) AS outstanding_amount,
        COALESCE(SUM(CASE WHEN o.status != 'cancelled' AND strftime('%Y-%m',o.order_date) = strftime('%Y-%m','now','localtime')
                   THEN o.total_amount END),0) AS monthly_order_value,
        COUNT(CASE WHEN o.status NOT IN ('received','cancelled') THEN 1 END) AS pending_orders
    FROM suppliers s LEFT JOIN purchase_orders o ON o.supplier_id = s.id GROUP BY s.id
"""


def list_suppliers(filters, number, size):
    conn = get_db_connection()
    text = f"%{filters.get('q', '')}%"
    status, pending = filters.get("status", "all"), filters.get("hasPendingOrder")
    pending = None if pending is None else str(pending).lower() == "true"
    result = page(conn, f"""
        SELECT * FROM ({SUPPLIERS})
        WHERE (name LIKE ? OR contact_person LIKE ? OR supplier_code LIKE ? OR email LIKE ?)
          AND (? = 'all' OR lower(status) = lower(?)) AND (? IS NULL OR (pending_orders > 0) = ?)
        ORDER BY name COLLATE NOCASE,id
    """, (text, text, text, text, status, status, pending, pending), number, size)
    for supplier in result["items"]:
        supplier["hasPendingOrder"] = bool(supplier["pendingOrders"])
        supplier["followUpRequired"] = bool(supplier["followUpRequired"])
    totals = conn.execute(f"""
        SELECT COUNT(*), COUNT(CASE WHEN lower(status) = 'active' THEN 1 END),
          COALESCE(SUM(pending_orders),0), COALESCE(SUM(outstanding_amount),0) FROM ({SUPPLIERS})
    """).fetchone()
    return {**result, "summary": dict(zip(("total","active","pending","payable"), totals))}


def get_supplier(supplier_id):
    supplier = dto(get_db_connection().execute(f"SELECT * FROM ({SUPPLIERS}) WHERE id = ?", (supplier_id,)).fetchone())
    if supplier:
        supplier["hasPendingOrder"] = bool(supplier["pendingOrders"])
        supplier["followUpRequired"] = bool(supplier["followUpRequired"])
    return supplier


def create_supplier(payload):
    fields = tuple(FIELDS.values())
    with transaction() as conn:
        cursor = conn.execute(
            f"INSERT INTO suppliers (supplier_code,{','.join(fields)}) VALUES (?,{','.join('?' for _ in fields)})",
            (next_number(conn, "suppliers", "SUP"), *[payload[field] for field in FIELDS]),
        )
        return get_supplier(cursor.lastrowid)


def update_supplier(supplier_id, payload):
    with transaction() as conn:
        conn.execute(
            f"UPDATE suppliers SET {','.join(f'{field} = ?' for field in FIELDS.values())}, updated_at = datetime('now') WHERE id = ?",
            (*[payload[field] for field in FIELDS], supplier_id),
        )
        return get_supplier(supplier_id)
