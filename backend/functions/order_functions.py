"""Purchase orders and atomic pack receipts."""
from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .errors import ConflictError, InvalidDataError, RecordNotFound
from .inventory_functions import MAX_STOCK, insert_batch, pack_size, require_medicine, stock_movement
from .records import amount, bounded_total, date_bounds, day, dto, next_number, page, rows

ORDERS = """
    SELECT o.*, s.name AS supplier_name, payment.method AS supplier_payment_method,
           payment.amount AS supplier_payment_amount, payment.recorded_at AS supplier_paid_at,
           payment.user_id AS supplier_paid_by_user_id, staff.full_name AS supplier_paid_by,
           COALESCE((SELECT SUM(quantity_ordered) FROM purchase_order_items WHERE purchase_order_id = o.id),0)
               AS item_count,
           CASE WHEN o.status IN ('processing','partially_received')
                     AND o.expected_delivery_date < date('now','localtime') THEN 'delayed'
                ELSE o.status END AS display_status
    FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id
    LEFT JOIN supplier_payments payment ON payment.order_id = o.id
    LEFT JOIN users staff ON staff.id = payment.user_id
"""


def list_purchase_orders(filters, number, size):
    start, end = date_bounds(filters)
    status, supplier = filters.get("status", "all"), filters.get("supplierId")
    text = f"%{filters.get('q', '')}%"
    connection = get_db_connection()
    result = page(connection, f"""
        SELECT * FROM ({ORDERS})
        WHERE (order_number LIKE ? OR supplier_name LIKE ?) AND (? = 'all' OR status = ? OR display_status = ?)
          AND (? IS NULL OR supplier_id = ?) AND (? IS NULL OR order_date >= ?) AND (? IS NULL OR order_date <= ?)
        ORDER BY id DESC
    """, (text, text, status, status, status, supplier, supplier, start, start, end, end), number, size)
    result["items"] = [order_status(order) for order in result["items"]]
    row = connection.execute(f"""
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


def order_status(order):
    return {**order, "workflowStatus": order["status"], "status": order["displayStatus"]}


def get_purchase_order(order_id):
    conn = get_db_connection()
    if conn.in_transaction:
        return read_purchase_order(conn, order_id)
    with conn:
        conn.execute("BEGIN")
        return read_purchase_order(conn, order_id)


def read_purchase_order(conn, order_id):
    order = dto(conn.execute(f"SELECT * FROM ({ORDERS}) WHERE id = ?", (order_id,)).fetchone())
    if order:
        order = order_status(order)
        order["lines"] = rows(conn.execute("""
            SELECT i.*, m.name AS medicine_name, m.sku, m.package_unit,
                   i.quantity_ordered - i.quantity_received AS quantity_remaining FROM purchase_order_items i
            JOIN medicines m ON m.id = i.medicine_id WHERE purchase_order_id = ? ORDER BY i.id
        """, (order_id,)))
        order["receipts"] = rows(conn.execute("""
            SELECT r.*, u.full_name AS performed_by FROM purchase_receipts r
            LEFT JOIN users u ON u.id = r.performed_by_user_id WHERE r.order_id = ? ORDER BY r.id DESC
        """, (order_id,)))
        receipt_lines = rows(conn.execute("""
            SELECT i.*, b.batch_number, b.expiry_date, m.name AS medicine_name
            FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id = i.receipt_id
            JOIN medicine_batches b ON b.id = i.batch_id JOIN medicines m ON m.id = b.medicine_id
            WHERE r.order_id = ? ORDER BY i.id
        """, (order_id,)))
        by_receipt = {}
        for line in receipt_lines:
            by_receipt.setdefault(line["receiptId"], []).append(line)
        for receipt in order["receipts"]:
            receipt["lines"] = by_receipt.get(receipt["id"], [])
        order["legacyReceiptMovements"] = rows(conn.execute("""
            SELECT s.id, s.created_at, s.reason, u.full_name AS performed_by, b.batch_number, b.expiry_date,
                   m.name AS medicine_name, s.quantity_change, COALESCE(m.base_unit, m.unit) AS unit
            FROM stock_movements s JOIN medicine_batches b ON b.id = s.medicine_batch_id
            JOIN medicines m ON m.id = b.medicine_id LEFT JOIN users u ON u.id = s.performed_by_user_id
            WHERE s.movement_type = 'receipt' AND s.reference_type = 'purchase_order' AND s.reference_id = ?
            ORDER BY s.id DESC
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
            medicine = require_medicine(conn, medicine_id)
            if not medicine["package_unit"] or medicine["catalogue_only"]:
                raise InvalidDataError("Set the pack unit before ordering this medicine.")
            if medicine_id in seen:
                raise InvalidDataError("Each medicine can appear only once on an order.")
            seen.add(medicine_id)
            if item["taxRate"] or item["discountAmount"]:
                raise InvalidDataError("Order tax and discounts are unavailable until purchase accounting rules are configured.")
            cost = amount(item["unitCost"])
            total = cost * item["quantity"]
            subtotal += total
            lines.append((medicine_id, item["quantity"], str(cost), str(total)))
        bounded_total(subtotal, "Order total")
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


def receive_purchase_order(order_id, payload, user_id, operation_key):
    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, f"receipt:{order_id}", payload,
                                lambda: _receive_purchase_order(conn, order_id, payload, user_id))


def _receive_purchase_order(conn, order_id, payload, user_id):
    order = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (order_id,)).fetchone()
    if order is None:
        raise RecordNotFound("Purchase order not found.")
    if order["status"] in ("received", "cancelled"):
        raise ConflictError("This purchase order is already closed.")
    receipt_id = conn.execute("""
        INSERT INTO purchase_receipts (order_id, performed_by_user_id, supplier_invoice_number, notes)
        VALUES (?, ?, ?, ?)
    """, (order_id, user_id, payload["supplierInvoiceNumber"], payload["notes"])).lastrowid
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
        if not medicine["package_unit"] or medicine["catalogue_only"]:
            raise InvalidDataError("Set the pack unit before receiving this medicine.")
        batches = conn.execute("""
            SELECT * FROM medicine_batches WHERE medicine_id = ? AND batch_number = ? COLLATE NOCASE
        """, (medicine["id"], item["batchNumber"])).fetchall()
        batch = next((candidate for candidate in batches if candidate["expiry_date"] == item["expiryDate"]), None)
        if batches and batch is None:
            raise ConflictError("This batch number already has a different expiry date for the medicine.")
        units = packs * pack_size(medicine)
        if batch:
            if batch["stock_in_base_units"] // pack_size(medicine) != batch["quantity_on_hand"]:
                raise ConflictError("The batch has inconsistent pack and base-unit quantities.")
            batch_cost = batch["purchase_price_per_pack"]
            if batch_cost is None:
                batch_cost = batch["purchase_price"]
            if batch["supplier_id"] != order["supplier_id"] or batch_cost is None or amount(batch_cost) != amount(purchase_price):
                raise ConflictError("The existing batch has a different supplier or purchase cost.")
            if item["mrp"] is not None and batch["mrp"] is not None and amount(item["mrp"]) != amount(batch["mrp"]):
                raise ConflictError("The existing batch has a different MRP.")
            batch_id = batch["id"]
        else:
            batch_id = insert_batch(conn, medicine, {
                **item, "quantityOnHand": 0, "stockInBaseUnits": 0, "supplierId": order["supplier_id"],
                "purchasePrice": None, "purchasePricePerPack": purchase_price,
            }, user_id)
        if units + (batch["stock_in_base_units"] if batch else 0) > MAX_STOCK:
            raise InvalidDataError("The receipt exceeds the maximum supported batch quantity.")
        conn.execute("""
            UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand + ?,
                stock_in_base_units = stock_in_base_units + ?, mrp = COALESCE(mrp, ?), updated_at = datetime('now') WHERE id = ?
        """, (packs, units, item["mrp"], batch_id))
        conn.execute("UPDATE purchase_order_items SET quantity_received = quantity_received + ? WHERE id = ?",
                     (packs, line_id))
        conn.execute("""
            INSERT INTO purchase_receipt_items (receipt_id, order_item_id, batch_id, quantity_received, purchase_price, mrp)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (receipt_id, line_id, batch_id, packs, purchase_price,
              item["mrp"] if item["mrp"] is not None else batch["mrp"] if batch else None))
        stock_movement(conn, batch_id, "receipt", units, user_id, "purchase_receipt", receipt_id, payload["notes"])
    pending = conn.execute("""
        SELECT 1 FROM purchase_order_items WHERE purchase_order_id = ? AND quantity_received < quantity_ordered LIMIT 1
    """, (order_id,)).fetchone()
    conn.execute("""
        UPDATE purchase_orders SET status = ?, received_at = CASE WHEN ? THEN datetime('now','localtime') ELSE received_at END,
            supplier_invoice_number = COALESCE(?, supplier_invoice_number), updated_at = datetime('now') WHERE id = ?
    """, ("partially_received" if pending else "received", not pending, payload["supplierInvoiceNumber"], order_id))
    return get_purchase_order(order_id)



def latest_purchase_cost(medicine_id):
    conn = get_db_connection()
    require_medicine(conn, medicine_id)
    row = conn.execute("""
        SELECT cost FROM (
            SELECT line.purchase_price AS cost, receipt.created_at AS recorded_at, 0 AS priority, line.id
            FROM purchase_receipt_items line JOIN purchase_receipts receipt ON receipt.id = line.receipt_id
            JOIN purchase_order_items order_line ON order_line.id = line.order_item_id
            WHERE order_line.medicine_id = ?
            UNION ALL
            SELECT COALESCE(purchase_price_per_pack, purchase_price), created_at, 1, id
            FROM medicine_batches WHERE medicine_id = ?
            UNION ALL
            SELECT line.unit_cost, o.created_at, 2, line.id
            FROM purchase_order_items line JOIN purchase_orders o ON o.id = line.purchase_order_id
            WHERE line.medicine_id = ? AND o.status <> 'cancelled'
        ) WHERE cost IS NOT NULL ORDER BY recorded_at DESC, priority, id DESC LIMIT 1
    """, (medicine_id, medicine_id, medicine_id)).fetchone()
    return {"unitCost": row["cost"] if row else None}


def transition_order(order_id, status):
    with transaction() as conn:
        order = conn.execute("SELECT status FROM purchase_orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise RecordNotFound("Purchase order not found.")
        if order["status"] == status:
            return get_purchase_order(order_id)
        allowed = ("processing",) if status == "in_transit" else ("processing", "in_transit")
        received = conn.execute("""
            SELECT 1 FROM purchase_order_items WHERE purchase_order_id = ? AND quantity_received > 0
        """, (order_id,)).fetchone()
        if order["status"] not in allowed or received:
            raise ConflictError("This order can no longer move to that status.")
        conn.execute("UPDATE purchase_orders SET status = ?, updated_at = datetime('now','localtime') WHERE id = ?",
                     (status, order_id))
        return get_purchase_order(order_id)


def pay_supplier(order_id, method, user_id, operation_key):
    def record():
        order = conn.execute("SELECT * FROM purchase_orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise RecordNotFound("Purchase order not found.")
        due = amount(order["total_amount"]) - amount(order["amount_paid"])
        if order["status"] != "received" or due <= 0:
            raise ConflictError("Only fully received orders with a balance can be paid.")
        conn.execute("INSERT INTO supplier_payments (order_id, amount, method, user_id) VALUES (?, ?, ?, ?)",
                     (order_id, str(due), method, user_id))
        conn.execute("UPDATE purchase_orders SET amount_paid = total_amount, updated_at = datetime('now','localtime') WHERE id = ?",
                     (order_id,))
        return get_purchase_order(order_id)

    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, f"supplier-payment:{order_id}", {"method": method}, record)
