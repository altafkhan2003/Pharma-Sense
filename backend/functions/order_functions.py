"""Purchase orders and atomic pack receipts."""
from database.db import get_db_connection, transaction
from .errors import ConflictError, InvalidDataError, RecordNotFound
from .inventory_functions import insert_batch, pack_size, require_medicine, stock_movement
from .records import amount, date_bounds, day, dto, next_number, page, rows

ORDERS = """
    SELECT o.*, s.name AS supplier_name,
           COALESCE((SELECT SUM(quantity_ordered) FROM purchase_order_items WHERE purchase_order_id = o.id),0)
               AS item_count,
           CASE WHEN o.status IN ('processing','partially_received')
                     AND o.expected_delivery_date < date('now','localtime') THEN 'delayed'
                ELSE o.status END AS display_status
    FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id
"""


def list_purchase_orders(filters, number, size):
    start, end = date_bounds(filters)
    status, supplier = filters.get("status", "all"), filters.get("supplierId")
    text = f"%{filters.get('q', '')}%"
    result = page(get_db_connection(), f"""
        SELECT * FROM ({ORDERS})
        WHERE (order_number LIKE ? OR supplier_name LIKE ?) AND (? = 'all' OR display_status = ?)
          AND (? IS NULL OR supplier_id = ?) AND (? IS NULL OR order_date >= ?) AND (? IS NULL OR order_date <= ?)
        ORDER BY id DESC
    """, (text, text, status, status, supplier, supplier, start, start, end, end), number, size)
    for order in result["items"]:
        order["status"] = order.pop("displayStatus")
    row = get_db_connection().execute(f"""
        SELECT COUNT(CASE WHEN status NOT IN ('received','cancelled') THEN 1 END),
               COUNT(CASE WHEN display_status = 'processing' THEN 1 END),
               COUNT(CASE WHEN display_status = 'in_transit' THEN 1 END),
               COUNT(CASE WHEN display_status = 'delayed' THEN 1 END),
               COUNT(CASE WHEN status = 'received' THEN 1 END),
               COALESCE(SUM(CASE WHEN status NOT IN ('received','cancelled') THEN total_amount - amount_paid END),0)
        FROM ({ORDERS})
    """).fetchone()
    result["summary"] = dict(zip(("activeCount", "processingCount", "inTransitCount", "delayedCount", "receivedCount", "outstandingValue"), row))
    return result


def get_purchase_order(order_id):
    conn = get_db_connection()
    order = dto(conn.execute(f"SELECT * FROM ({ORDERS}) WHERE id = ?", (order_id,)).fetchone())
    if order:
        order["status"] = order.pop("displayStatus")
        order["lines"] = rows(conn.execute("""
            SELECT i.*, m.name AS medicine_name, m.sku FROM purchase_order_items i
            JOIN medicines m ON m.id = i.medicine_id WHERE purchase_order_id = ? ORDER BY i.id
        """, (order_id,)))
    return order


def create_purchase_order(payload, user_id):
    with transaction() as conn:
        supplier = conn.execute("SELECT status FROM suppliers WHERE id = ?", (payload["supplierId"],)).fetchone()
        if not supplier or supplier["status"].lower() != "active":
            raise RecordNotFound("Choose an active supplier.")
        seen = set()
        lines = []
        subtotal = 0
        for item in payload["items"]:
            medicine_id = item["medicineId"]
            require_medicine(conn, medicine_id)
            if medicine_id in seen:
                raise InvalidDataError("Each medicine can appear only once on an order.")
            seen.add(medicine_id)
            if item["taxRate"] or item["discountAmount"]:
                raise InvalidDataError("Order tax and discounts are unavailable until purchase accounting rules are configured.")
            cost = amount(item["unitCost"])
            total = cost * item["quantity"]
            subtotal += total
            lines.append((medicine_id, item["quantity"], str(cost), str(total)))
        order_id = conn.execute("""
            INSERT INTO purchase_orders (order_number, supplier_id, order_date, expected_delivery_date,
                status, subtotal, total_amount, notes, created_by_user_id)
            VALUES (?, ?, ?, ?, 'processing', ?, ?, ?, ?)
        """, (next_number(conn, "purchase_orders", "PO"), payload["supplierId"], day(),
              payload["expectedDeliveryDate"], str(subtotal), str(subtotal), payload["notes"], user_id)).lastrowid
        conn.executemany("""
            INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity_ordered, unit_cost, line_total)
            VALUES (?, ?, ?, ?, ?)
        """, [(order_id, *line) for line in lines])
        return get_purchase_order(order_id)


def receive_purchase_order(order_id, payload, user_id):
    with transaction() as conn:
        order = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            return None
        if order["status"] in ("received", "cancelled"):
            raise ConflictError("This purchase order is already closed.")
        seen = set()
        for item in payload["items"]:
            line_id = item["purchaseOrderItemId"]
            line = conn.execute("SELECT * FROM purchase_order_items WHERE id = ? AND purchase_order_id = ?",
                                (line_id, order_id)).fetchone()
            if line is None:
                raise RecordNotFound("Purchase order line not found.")
            if line_id in seen:
                raise InvalidDataError("Send one batch per order line per receipt.")
            seen.add(line_id)
            packs = item["quantityReceived"]
            if packs > line["quantity_ordered"] - line["quantity_received"]:
                raise ConflictError("The receipt exceeds the remaining ordered quantity.")
            if item["expiryDate"] < day():
                raise InvalidDataError("Expired batches cannot be received.")
            medicine = require_medicine(conn, line["medicine_id"])
            purchase_price = item["purchasePrice"] if item["purchasePrice"] is not None else line["unit_cost"]
            batch = conn.execute("""
                SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? AND expiry_date = ?
            """, (medicine["id"], item["batchNumber"], item["expiryDate"])).fetchone()
            units = packs * pack_size(medicine)
            if batch:
                if batch["supplier_id"] != order["supplier_id"] or amount(batch["purchase_price_per_pack"] or 0) != amount(purchase_price):
                    raise ConflictError("The existing batch has a different supplier or purchase cost.")
                batch_id = batch["id"]
            else:
                batch_id = insert_batch(conn, medicine, {
                    **item, "quantityOnHand": 0, "stockInBaseUnits": 0, "supplierId": order["supplier_id"],
                    "purchasePrice": None, "purchasePricePerPack": purchase_price,
                }, user_id)
            conn.execute("""
                UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand + ?,
                    stock_in_base_units = stock_in_base_units + ?, updated_at = datetime('now') WHERE id = ?
            """, (packs, units, batch_id))
            conn.execute("UPDATE purchase_order_items SET quantity_received = quantity_received + ? WHERE id = ?",
                         (packs, line_id))
            stock_movement(conn, batch_id, "receipt", units, user_id, "purchase_order", order_id, payload["notes"])
        pending = conn.execute("""
            SELECT 1 FROM purchase_order_items WHERE purchase_order_id = ? AND quantity_received < quantity_ordered LIMIT 1
        """, (order_id,)).fetchone()
        conn.execute("""
            UPDATE purchase_orders SET status = ?, received_at = CASE WHEN ? THEN datetime('now') ELSE received_at END,
                supplier_invoice_number = COALESCE(?, supplier_invoice_number), updated_at = datetime('now') WHERE id = ?
        """, ("partially_received" if pending else "received", not pending, payload["supplierInvoiceNumber"], order_id))
        return get_purchase_order(order_id)
