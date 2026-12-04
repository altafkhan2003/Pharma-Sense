"""Purchase orders and atomic pack receipts."""
from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import ConflictError, DomainConflict, InvalidDataError, RecordNotFound
from .inventory_functions import MAX_STOCK, insert_batch, pack_size, require_medicine, stock_movement
from .payment_access import require_payment_access
from .pilot import payment_policy
from .records import amount, bounded_total, date_bounds, day, dto, next_number, page, rows

OPEN_STATUSES = ("processing", "in_transit", "partially_received")
RECEIVED_STATUSES = ("received", "short_closed")
SUPPLIER_DUE = "status IN ('received','short_closed') AND payable_balance > 0"
SUPPLIER_APPROVAL_AGE = "MAX(0, CAST(julianday(business_day()) - julianday(event_day(payable_approved_at)) AS INTEGER))"
LATE_ORDER = """(o.status IN ('processing','in_transit','partially_received')
    AND o.expected_delivery_date < business_day() AND EXISTS (
        SELECT 1 FROM purchase_order_items i WHERE i.purchase_order_id = o.id
            AND i.quantity_received < i.quantity_ordered
    ))"""

ORDERS = f"""
    SELECT o.*, {SUPPLIER_APPROVAL_AGE} AS days_since_approval, f.payable_approval_id, f.payable_amount, f.payable_basis, f.payable_source_reference,
           f.payable_approved_by, f.payable_approved_at, f.received_amount, f.payable_balance,
           s.name AS supplier_name, payment.method AS supplier_payment_method,
           payment.amount AS supplier_payment_amount, payment.recorded_at AS supplier_paid_at,
           payment.user_id AS supplier_paid_by_user_id, staff.full_name AS supplier_paid_by,
           COALESCE((SELECT SUM(quantity_ordered) FROM purchase_order_items WHERE purchase_order_id = o.id),0)
               AS item_count,
           COALESCE({LATE_ORDER}, 0) AS is_delayed,
           CASE WHEN {LATE_ORDER} THEN 'delayed' ELSE o.status END AS display_status
    FROM purchase_orders o JOIN suppliers s ON s.id = o.supplier_id
    JOIN order_finance f ON f.id = o.id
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
        WHERE (order_number LIKE ? OR supplier_name LIKE ?) AND
          (? = 'all' OR status = ? OR display_status = ?
           OR (? = 'open' AND status IN ('processing','in_transit','partially_received'))
           OR (? = 'unpaid_received' AND ({SUPPLIER_DUE})))
          AND (? IS NULL OR supplier_id = ?) AND (? IS NULL OR order_date >= ?) AND (? IS NULL OR order_date <= ?)
        ORDER BY id DESC
    """, (text, text, status, status, status, status, status, supplier, supplier, start, start, end, end), number, size)
    result["items"] = [order_status(order) for order in result["items"]]
    row = connection.execute(f"""
        SELECT COUNT(CASE WHEN status NOT IN ('received','short_closed','cancelled') THEN 1 END),
               COUNT(CASE WHEN status = 'processing' THEN 1 END),
               COUNT(CASE WHEN status = 'in_transit' THEN 1 END),
               COUNT(CASE WHEN display_status = 'delayed' THEN 1 END),
               COUNT(CASE WHEN status = 'received' THEN 1 END),
               COALESCE(SUM(CASE WHEN status NOT IN ('received','short_closed','cancelled') THEN total_amount - amount_paid END),0),
               ROUND(COALESCE(SUM(CASE WHEN {SUPPLIER_DUE} THEN payable_balance END),0),2),
               COUNT(CASE WHEN status IN ('received','short_closed') AND payable_approval_id IS NULL THEN 1 END),
               ROUND(COALESCE(SUM(CASE WHEN status IN ('received','short_closed') AND payable_balance < 0 THEN -payable_balance END),0),2)
        FROM ({ORDERS})
    """).fetchone()
    result["summary"] = dict(zip(("activeCount", "processingCount", "inTransitCount", "delayedCount", "receivedCount", "outstandingValue", "approvedAmountDue", "pendingPayableApprovals", "overpaidAmount"), row))
    return result


def order_status(order):
    return {**order, "isDelayed": bool(order["isDelayed"]), "workflowStatus": order["status"], "status": order["displayStatus"]}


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
                   CASE WHEN ? THEN 0 ELSE i.quantity_ordered - i.quantity_received END AS quantity_remaining,
                   CASE WHEN ? THEN i.quantity_ordered - i.quantity_received ELSE 0 END AS quantity_short_closed
            FROM purchase_order_items i
            JOIN medicines m ON m.id = i.medicine_id WHERE purchase_order_id = ? ORDER BY i.id
        """, (order["workflowStatus"] == "short_closed", order["workflowStatus"] == "short_closed", order_id)))
        order["shortClosure"] = dto(conn.execute("""
            SELECT closure.*, u.full_name AS closed_by_name FROM purchase_short_closures closure
            JOIN users u ON u.id = closure.closed_by WHERE closure.order_id = ?
        """, (order_id,)).fetchone())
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
        order["payableApprovals"] = rows(conn.execute("""
            SELECT p.*, u.full_name AS approved_by_name FROM order_payable_approvals p
            JOIN users u ON u.id = p.approved_by WHERE p.order_id = ? ORDER BY p.id DESC
        """, (order_id,)))
        order["legacyReceiptMovements"] = rows(conn.execute("""
            SELECT s.id, s.created_at, s.reason, u.full_name AS performed_by, b.batch_number, b.expiry_date,
                   m.name AS medicine_name, s.quantity_change, COALESCE(m.base_unit, m.unit) AS unit
            FROM stock_movements s JOIN medicine_batches b ON b.id = s.medicine_batch_id
            JOIN medicines m ON m.id = b.medicine_id LEFT JOIN users u ON u.id = s.performed_by_user_id
            WHERE s.movement_type = 'receipt' AND s.reference_type = 'purchase_order' AND s.reference_id = ?
            ORDER BY s.id DESC
        """, (order_id,)))
    return order


def create_purchase_order(payload, user_id, operation_key):
    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, "purchase-order", payload,
                                lambda: _create_purchase_order(conn, payload, user_id))


def _create_purchase_order(conn, payload, user_id):
    if payload["expectedDeliveryDate"] < day():
        raise InvalidDataError("Choose today or a future delivery date.")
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
        lines.append((medicine_id, item["quantity"], str(cost), str(total),
                      medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"]))
    bounded_total(subtotal, "Order total")
    order_id = conn.execute("""
        INSERT INTO purchase_orders (order_number, supplier_id, order_date, expected_delivery_date,
            status, subtotal, total_amount, notes, created_by_user_id, created_at)
        VALUES (?, ?, ?, ?, 'processing', ?, ?, ?, ?, utc_now())
    """, (next_number(conn, "purchase_orders", "PO"), payload["supplierId"], day(),
          payload["expectedDeliveryDate"], str(subtotal), str(subtotal), payload["notes"], user_id)).lastrowid
    conn.executemany("""
        INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity_ordered, unit_cost, line_total,
            pack_quantity_snapshot, pack_unit_snapshot, base_unit_snapshot)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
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
    if order["status"] not in OPEN_STATUSES:
        raise ConflictError("This purchase order is already closed.")
    receipt_id = conn.execute("""
        INSERT INTO purchase_receipts (order_id, performed_by_user_id, supplier_invoice_number, notes, created_at)
        VALUES (?, ?, ?, ?, utc_now())
    """, (order_id, user_id, payload["supplierInvoiceNumber"], payload["notes"])).lastrowid
    seen = set()
    for item in payload["items"]:
        line_id = item["purchaseOrderItemId"]
        line = conn.execute("SELECT * FROM purchase_order_items WHERE id = ? AND purchase_order_id = ?",
                            (line_id, order_id)).fetchone()
        if line is None:
            raise RecordNotFound("Purchase order line not found.")
        # Check the lot identity per line, then update line totals incrementally
        # under the same writer lock. A later invalid split rolls back the receipt.
        lot = (line_id, item["batchNumber"].casefold())
        if lot in seen:
            raise InvalidDataError("Combine duplicate batch rows on the same order line.")
        seen.add(lot)
        packs = item["quantityReceived"]
        if packs > line["quantity_ordered"] - line["quantity_received"]:
            raise ConflictError("The receipt exceeds the remaining ordered quantity.")
        if item["expiryDate"] < day():
            raise InvalidDataError("Expired batches cannot be received.")
        medicine = require_medicine(conn, line["medicine_id"])
        cost_source = "receipt" if item["purchasePrice"] is not None else "order_quote"
        purchase_price = str(amount(item["purchasePrice"] if cost_source == "receipt" else line["unit_cost"]))
        if line["pack_quantity_snapshot"] is not None and (
            line["pack_quantity_snapshot"], line["pack_unit_snapshot"], line["base_unit_snapshot"]
        ) != (medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"]):
            raise DomainConflict("ORDER_PACK_CHANGED", "Restore the ordered pack definition or resolve the order before receiving.")
        if not medicine["package_unit"] or medicine["catalogue_only"]:
            raise InvalidDataError("Set the pack unit before receiving this medicine.")
        batches = conn.execute("""
            SELECT * FROM medicine_batches WHERE medicine_id = ? AND lower(trim(batch_number)) = lower(trim(?))
        """, (medicine["id"], item["batchNumber"])).fetchall()
        batch = next((candidate for candidate in batches if candidate["expiry_date"] == item["expiryDate"]), None)
        if batches and batch is None:
            raise ConflictError("This batch number already has a different expiry date for the medicine.")
        units = packs * pack_size(medicine)
        if batch:
            if batch["quality_status"] != "available":
                raise DomainConflict("BATCH_QUALITY_BLOCKED", "A held or disposed batch cannot receive stock.")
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
                stock_in_base_units = stock_in_base_units + ?, mrp = COALESCE(mrp, ?), updated_at = utc_now() WHERE id = ?
        """, (packs, units, item["mrp"], batch_id))
        conn.execute("UPDATE purchase_order_items SET quantity_received = quantity_received + ? WHERE id = ?",
                     (packs, line_id))
        conn.execute("""
            INSERT INTO purchase_receipt_items (receipt_id, order_item_id, batch_id, quantity_received, purchase_price, mrp, cost_source)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (receipt_id, line_id, batch_id, packs, purchase_price,
              item["mrp"] if item["mrp"] is not None else batch["mrp"] if batch else None, cost_source))
        stock_movement(conn, batch_id, "receipt", units, user_id, "purchase_receipt", receipt_id, payload["notes"])
    pending = conn.execute("""
        SELECT 1 FROM purchase_order_items WHERE purchase_order_id = ? AND quantity_received < quantity_ordered LIMIT 1
    """, (order_id,)).fetchone()
    status = "partially_received" if pending else "received"
    conn.execute("""
        UPDATE purchase_orders SET status = ?, received_at = CASE WHEN ? THEN utc_now() ELSE received_at END,
            supplier_invoice_number = COALESCE(?, supplier_invoice_number), updated_at = utc_now() WHERE id = ?
    """, (status, not pending, payload["supplierInvoiceNumber"], order_id))
    if order["status"] != status:
        record_event(conn, user_id, "order.received", "purchase_order", order_id,
                     before={"status": order["status"]}, after={"status": status, "receiptId": receipt_id})
    return get_purchase_order(order_id)



def supplier_purchase_cost(medicine_id, supplier_id):
    conn = get_db_connection()
    medicine = require_medicine(conn, medicine_id)
    found = dto(conn.execute("""
        WITH candidates AS (
            SELECT line.purchase_price AS unit_cost, receipt.created_at AS recorded_at,
                CASE line.cost_source WHEN 'receipt' THEN 'receipt'
                    WHEN 'order_quote' THEN 'receipt_quote' ELSE 'legacy_receipt' END AS source,
                o.order_number AS reference, s.id AS supplier_id, s.name AS supplier_name,
                CASE line.cost_source WHEN 'receipt' THEN 0 WHEN 'order_quote' THEN 2 ELSE 1 END AS priority, line.id
            FROM purchase_receipt_items line JOIN purchase_receipts receipt ON receipt.id = line.receipt_id
            JOIN purchase_order_items item ON item.id = line.order_item_id
            JOIN purchase_orders o ON o.id = receipt.order_id JOIN suppliers s ON s.id = o.supplier_id
            WHERE item.medicine_id = :medicine AND o.supplier_id = :supplier AND (
                item.pack_quantity_snapshot IS NULL OR (item.pack_quantity_snapshot = :size
                    AND item.pack_unit_snapshot IS :unit AND item.base_unit_snapshot IS :base))
            UNION ALL
            SELECT item.unit_cost, o.created_at, 'order_quote', o.order_number, s.id, s.name, 3, item.id
            FROM purchase_order_items item JOIN purchase_orders o ON o.id = item.purchase_order_id
            JOIN suppliers s ON s.id = o.supplier_id
            WHERE item.medicine_id = :medicine AND o.supplier_id = :supplier AND o.status <> 'cancelled'
                AND item.pack_quantity_snapshot = :size AND item.pack_unit_snapshot IS :unit
                AND item.base_unit_snapshot IS :base
        )
        SELECT unit_cost, recorded_at, source, reference, supplier_id, supplier_name FROM candidates
        ORDER BY priority, recorded_at DESC, id DESC LIMIT 1
    """, {"medicine": medicine_id, "supplier": supplier_id, "size": medicine["package_quantity"],
          "unit": medicine["package_unit"], "base": medicine["base_unit"]}).fetchone())
    return found or {"unitCost": None, "source": None}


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


def transition_order(order_id, status, user_id=None):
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
        conn.execute("UPDATE purchase_orders SET status = ?, updated_at = utc_now() WHERE id = ?",
                     (status, order_id))
        record_event(conn, user_id, "order.transitioned", "purchase_order", order_id,
                     before={"status": order["status"]}, after={"status": status})
        return get_purchase_order(order_id)


def short_close(order_id, payload, user_id, key):
    def close():
        order = conn.execute("SELECT status FROM purchase_orders WHERE id = ?", (order_id,)).fetchone()
        if order is None:
            raise RecordNotFound("Purchase order not found.")
        received, ordered = conn.execute("""
            SELECT COALESCE(SUM(quantity_received),0), COALESCE(SUM(quantity_ordered),0)
            FROM purchase_order_items WHERE purchase_order_id = ?
        """, (order_id,)).fetchone()
        if order["status"] != "partially_received" or not 0 < received < ordered:
            raise DomainConflict("SHORT_CLOSE_UNAVAILABLE", "A short close requires a partially received order with a remainder.")
        if received != payload["expectedReceivedPacks"]:
            raise DomainConflict("RECEIPT_CHANGED", "Review the current received quantity before closing the remainder.")
        conn.execute("INSERT INTO purchase_short_closures (order_id, reason, closed_by, closed_at) VALUES (?, ?, ?, utc_now())",
                     (order_id, payload["reason"], user_id))
        conn.execute("UPDATE purchase_orders SET status = 'short_closed', updated_at = utc_now() WHERE id = ?",
                     (order_id,))
        record_event(conn, user_id, "order.short_closed", "purchase_order", order_id,
                     before={"status": order["status"]},
                     after={"status": "short_closed", "receivedPacks": received, "shortClosedPacks": ordered - received})
        return get_purchase_order(order_id)

    with transaction() as conn:
        return replayable_write(conn, user_id, key, f"purchase-short-close:{order_id}", payload, close)


def approve_payable(order_id, payload, user_id):
    with transaction() as conn:
        order = conn.execute("""
            SELECT o.status, f.* FROM purchase_orders o JOIN order_finance f ON f.id = o.id
            WHERE o.id = ?
        """, (order_id,)).fetchone()
        if order is None:
            raise RecordNotFound("Purchase order not found.")
        if order["status"] not in RECEIVED_STATUSES:
            raise DomainConflict("ORDER_NOT_RECEIVED", "Complete receiving or short-close the order before approving a payable.")
        if payload["previousApprovalId"] != order["payable_approval_id"]:
            raise DomainConflict("PAYABLE_CHANGED", "Another approval was recorded. Reload the order before continuing.")
        if order["payable_approval_id"] is not None and conn.execute(
            "SELECT 1 FROM supplier_payments WHERE order_id = ?", (order_id,)
        ).fetchone():
            raise DomainConflict("PAYABLE_ALREADY_SETTLED", "This payable has a posted payment. Review corrections outside this workflow.")
        received = order["received_amount"]
        if payload["basis"] == "receipts":
            incomplete = conn.execute("""
                SELECT 1 FROM purchase_order_items i
                WHERE i.purchase_order_id = ? AND ((? AND i.quantity_received <> i.quantity_ordered)
                    OR i.quantity_received <> COALESCE((
                        SELECT SUM(line.quantity_received) FROM purchase_receipt_items line
                        JOIN purchase_receipts receipt ON receipt.id = line.receipt_id
                        WHERE line.order_item_id = i.id AND receipt.order_id = i.purchase_order_id
                    ), 0)) LIMIT 1
            """, (order_id, order["status"] == "received")).fetchone()
            if received is None or incomplete:
                raise DomainConflict("RECEIPT_COST_INCOMPLETE", "Receipt costs are incomplete. Review the supplier invoice.")
            if amount(received) != amount(payload["amount"]):
                raise DomainConflict("PAYABLE_CHANGED", "The proposed amount must match the recorded receipt total.")
        approval = conn.execute("""
            INSERT INTO order_payable_approvals (order_id, amount, received_amount, basis, source_reference, approved_by, approved_at)
            VALUES (?, ?, ?, ?, ?, ?, utc_now())
        """, (order_id, str(payload["amount"]), received, payload["basis"], payload["sourceReference"], user_id))
        record_event(conn, user_id, "order.payable_approved", "purchase_order", order_id,
                     before={"approvalId": order["payable_approval_id"], "amount": order["payable_amount"]},
                     after={"approvalId": approval.lastrowid, "amount": str(payload["amount"]), "basis": payload["basis"]})
        return get_purchase_order(order_id)


def pay_supplier(order_id, payload, user_id, operation_key):
    def record():
        order = conn.execute("""
            SELECT o.status, f.* FROM purchase_orders o JOIN order_finance f ON f.id = o.id
            WHERE o.id = ?
        """, (order_id,)).fetchone()
        if order is None:
            raise RecordNotFound("Purchase order not found.")
        if order["status"] not in RECEIVED_STATUSES or order["payable_approval_id"] is None:
            raise DomainConflict("PAYABLE_APPROVAL_REQUIRED", "Approve the completed order's payable before settling it.")
        if payload.get("payableApprovalId") != order["payable_approval_id"]:
            raise DomainConflict("PAYABLE_CHANGED", "Review the current approval and payable balance before paying.")
        due = amount(order["payable_balance"])
        if due < 0:
            raise DomainConflict("SUPPLIER_OVERPAID", "Posted payments exceed the approved payable. Review the overpayment.")
        if due == 0 or conn.execute("SELECT 1 FROM supplier_payments WHERE order_id = ?", (order_id,)).fetchone():
            raise DomainConflict("SUPPLIER_PAYMENT_CLOSED", "This order has no payable balance eligible for settlement.")
        conn.execute("INSERT INTO supplier_payments (order_id, amount, method, user_id, recorded_at) VALUES (?, ?, ?, ?, utc_now())",
                     (order_id, str(due), payload["method"], user_id))
        conn.execute("UPDATE purchase_orders SET amount_paid = ?, updated_at = utc_now() WHERE id = ?",
                     (order["payable_amount"], order_id))
        if payment_policy() != "legacy":
            record_event(conn, user_id, "payment.supplier_paid", "purchase_order", order_id,
                         before={"amountDue": str(due), "approvalId": order["payable_approval_id"]},
                         after={"amountDue": "0.00", "approvalId": order["payable_approval_id"],
                                "method": payload["method"], "amount": str(due)})
        return get_purchase_order(order_id)

    with transaction() as conn:
        require_payment_access(conn, user_id, "payments.supplier")
        return replayable_write(conn, user_id, operation_key, f"supplier-payment:{order_id}", payload, record)
