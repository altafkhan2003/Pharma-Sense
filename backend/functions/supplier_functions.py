"""Supplier directory and purchasing balances."""
from database.db import get_db_connection, transaction
from .records import dto, next_number, page
from .admin_audit import record_event
from .errors import ConflictError

FIELDS = {
    "name": "name", "contactPerson": "contact_person", "phone": "phone", "email": "email",
    "address": "address", "paymentTerms": "payment_terms", "categories": "categories",
    "gstin": "gstin", "status": "status", "followUpRequired": "follow_up_required",
}
SUPPLIERS = """
    SELECT s.*, MAX(o.order_date) AS last_order_date,
        ROUND(COALESCE(SUM(CASE WHEN o.status IN ('received','short_closed') AND f.payable_balance > 0 THEN f.payable_balance END),0),2) AS outstanding_amount,
        COUNT(CASE WHEN o.status IN ('received','short_closed') AND f.payable_approval_id IS NULL THEN 1 END) AS pending_payable_approvals,
        ROUND(COALESCE(SUM(CASE WHEN o.status IN ('received','short_closed') AND f.payable_balance < 0 THEN -f.payable_balance END),0),2) AS overpaid_amount,
        COALESCE(SUM(CASE WHEN o.status != 'cancelled' AND strftime('%Y-%m',o.order_date) = substr(business_day(), 1, 7)
                   THEN o.total_amount END),0) AS monthly_order_value,
        COUNT(CASE WHEN o.status NOT IN ('received','short_closed','cancelled') THEN 1 END) AS pending_orders
    FROM suppliers s LEFT JOIN purchase_orders o ON o.supplier_id = s.id
    LEFT JOIN order_finance f ON f.id = o.id GROUP BY s.id
"""


def list_suppliers(filters, number, size, can_view_orders=True):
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
          COALESCE(SUM(pending_orders),0), ROUND(COALESCE(SUM(outstanding_amount),0),2),
          COALESCE(SUM(pending_payable_approvals),0), ROUND(COALESCE(SUM(overpaid_amount),0),2) FROM ({SUPPLIERS})
    """).fetchone()
    summary = dict(zip(("total", "active", "pending", "payable", "pendingPayableApprovals", "overpaidAmount"), totals))
    if not can_view_orders:
        summary = {key: summary[key] for key in ("total", "active")}
    return {**result, "items": [supplier_fields(item, can_view_orders) for item in result["items"]], "summary": summary}


def supplier_fields(supplier, can_view_orders):
    order_fields = {"hasPendingOrder", "lastOrderDate", "monthlyOrderValue", "outstandingAmount", "pendingOrders", "pendingPayableApprovals", "overpaidAmount"}
    return supplier if can_view_orders else {key: value for key, value in supplier.items() if key not in order_fields}


def list_order_suppliers(query, number, size):
    text = f"%{query}%"
    return page(get_db_connection(), """
        SELECT id, name, supplier_code FROM suppliers
        WHERE lower(status) = 'active' AND (name LIKE ? OR supplier_code LIKE ?)
        ORDER BY name COLLATE NOCASE, id
    """, (text, text), number, size)


def check_duplicate(connection, payload, supplier_id=None):
    if connection.execute("""
        SELECT 1 FROM suppliers
        WHERE (? IS NULL OR id <> ?) AND (
            lower(trim(name)) = lower(?) OR
            (NULLIF(trim(email), '') IS NOT NULL AND lower(trim(email)) = lower(?)) OR
            (NULLIF(trim(gstin), '') IS NOT NULL AND upper(trim(gstin)) = upper(?))
        ) LIMIT 1
    """, (supplier_id, supplier_id, payload["name"], payload["email"], payload["gstin"])).fetchone():
        raise ConflictError("A supplier already exists with this name, email, or GSTIN.")


def get_supplier(supplier_id):
    supplier = dto(get_db_connection().execute(f"SELECT * FROM ({SUPPLIERS}) WHERE id = ?", (supplier_id,)).fetchone())
    if supplier:
        supplier["hasPendingOrder"] = bool(supplier["pendingOrders"])
        supplier["followUpRequired"] = bool(supplier["followUpRequired"])
    return supplier


def create_supplier(payload, user_id=None):
    fields = tuple(FIELDS.values())
    with transaction() as conn:
        check_duplicate(conn, payload)
        cursor = conn.execute(
            f"INSERT INTO suppliers (supplier_code,{','.join(fields)},created_at) VALUES (?,{','.join('?' for _ in fields)},utc_now())",
            (next_number(conn, "suppliers", "SUP"), *[payload[field] for field in FIELDS]),
        )
        record_event(conn, user_id, "supplier.created", "supplier", cursor.lastrowid,
                     after={"status": payload["status"], "followUpRequired": payload["followUpRequired"]})
        return get_supplier(cursor.lastrowid)


def update_supplier(supplier_id, payload, user_id=None):
    with transaction() as conn:
        current = conn.execute("SELECT * FROM suppliers WHERE id = ?", (supplier_id,)).fetchone()
        if current is None:
            return None
        check_duplicate(conn, payload, supplier_id)
        conn.execute(
            f"UPDATE suppliers SET {','.join(f'{field} = ?' for field in FIELDS.values())}, updated_at = utc_now() WHERE id = ?",
            (*[payload[field] for field in FIELDS], supplier_id),
        )
        changed = [key for key, field in FIELDS.items() if current[field] != payload[key]]
        if changed:
            record_event(conn, user_id, "supplier.updated", "supplier", supplier_id,
                         before={"status": current["status"], "followUpRequired": bool(current["follow_up_required"])},
                         after={"status": payload["status"], "followUpRequired": payload["followUpRequired"],
                                "changedFields": changed})
        return get_supplier(supplier_id)
