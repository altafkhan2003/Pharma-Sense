"""Invoice reads and atomic, first-expiry-first-out pack sales."""
from decimal import Decimal, ROUND_DOWN
import hashlib
import hmac
import json
import re

from flask import current_app

from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import ConflictError, DomainConflict, InsufficientStockError, InvalidDataError, RecordNotFound
from .inventory_functions import pack_size, require_medicine, stock_movement
from .payment_access import require_payment_access
from .pilot import payment_policy
from .records import amount, bounded_total, date_bounds, day, dto, next_number, page, range_conditions, rows
from .settings_functions import invoice_profile

CREDIT_DUE = """lower(payment_method) = 'credit' AND lower(payment_status) IN ('pending', 'partial')
    AND ROUND(total_amount - amount_paid, 2) > 0"""
INVOICE_AGE = "MAX(0, CAST(julianday(business_day()) - julianday(date(sale_date)) AS INTEGER))"

INVOICES = """
    SELECT s.*, settlement.method AS settlement_method, settlement.amount AS settlement_amount,
           settlement.recorded_at AS settled_at, settlement.user_id AS settled_by_user_id,
           staff.full_name AS settled_by, COALESCE((SELECT SUM(quantity) FROM sale_items WHERE sale_id = s.id),0) AS item_count
    FROM sales AS s LEFT JOIN invoice_settlements settlement ON settlement.sale_id = s.id
    LEFT JOIN users staff ON staff.id = settlement.user_id
"""


def filtered_invoices(filters):
    start, end = date_bounds(filters)
    values = {
        "q": filters.get("q", ""), "customer": filters.get("customer", ""),
        "medicineId": filters.get("medicineId"), "medicine": filters.get("medicine", ""), "status": filters.get("paymentStatus", "all"),
        "method": filters.get("paymentMethod"), "start": start, "end": end,
        "minAmount": filters.get("minAmount"), "maxAmount": filters.get("maxAmount"),
    }
    query = f"""
        SELECT * FROM ({INVOICES}) invoice
        WHERE (:q = '' OR instr(lower(invoice_number), lower(:q)) OR
               instr(lower(customer_name), lower(:q)) OR instr(lower(customer_phone), lower(:q)))
          AND (:customer = '' OR instr(lower(customer_name), lower(:customer)) OR
               instr(lower(customer_phone), lower(:customer)))
          AND ((:medicineId IS NULL AND :medicine = '') OR EXISTS (
              SELECT 1 FROM sale_items WHERE sale_id = invoice.id
                AND (:medicineId IS NULL OR medicine_id = :medicineId)
                AND (:medicine = '' OR instr(lower(medicine_name_snapshot), lower(:medicine))
                     OR instr(lower(sku_snapshot), lower(:medicine)))))
          AND (:status = 'all' OR lower(payment_status) = lower(:status))
          AND (:method IS NULL OR lower(payment_method) = lower(:method)
               OR lower(settlement_method) = lower(:method))
          AND {range_conditions('date(sale_date)', start, end)}
          AND (:minAmount IS NULL OR total_amount >= :minAmount)
          AND (:maxAmount IS NULL OR total_amount <= :maxAmount)
    """
    return query, values


def list_sales(filters, number, size):
    conn = get_db_connection()
    query, args = filtered_invoices(filters)
    if filters.get("creditDue"):
        query = f"SELECT * FROM ({query}) WHERE {CREDIT_DUE}"
    totals = conn.execute(f"""
        SELECT COUNT(*), COALESCE(SUM(total_amount),0), COALESCE(AVG(total_amount),0),
               COALESCE(SUM(total_amount - amount_paid),0), EXISTS(SELECT 1 FROM sales)
        FROM ({query})
    """, args).fetchone()
    timed = f"SELECT invoice.*, {INVOICE_AGE} AS age_days, ROUND(total_amount - amount_paid, 2) AS amount_due FROM ({query}) invoice"
    result = page(conn, f"{timed} ORDER BY id DESC", args, number, size, total=totals[0])
    summary = dict(zip(("totalAmount", "averageInvoice", "amountDue"),
                       (float(amount(value)) for value in totals[1:4])))
    summary["hasInvoices"] = bool(totals[4])
    return {**result, "summary": summary}


def get_sale(sale_id):
    conn = get_db_connection()
    invoice = dto(conn.execute(f"SELECT * FROM ({INVOICES}) WHERE id = ?", (sale_id,)).fetchone())
    if invoice:
        profile_id = invoice.pop("invoiceProfileId", None)
        approved = invoice_profile(conn, profile_id) if profile_id else None
        invoice["seller"] = {
            key: approved[key] for key in ("sellerName", "address", "gstin", "licenseNumber",
                                           "phone", "stateName", "localTaxLabel")
        } if approved else None
        invoice["lines"] = rows(conn.execute("""
            SELECT *, medicine_name_snapshot AS medicine_name, sku_snapshot AS sku,
                      batch_number_snapshot AS batch_number FROM sale_items WHERE sale_id = ? ORDER BY id
        """, (sale_id,)))
    return invoice


def approve_lot_price(medicine_id, batch_id, data, user_id):
    with transaction() as conn:
        medicine = require_medicine(conn, medicine_id)
        batch = conn.execute(
            "SELECT * FROM medicine_batches WHERE id = ? AND medicine_id = ?", (batch_id, medicine_id)
        ).fetchone()
        if batch is None:
            raise RecordNotFound("Batch not found.")
        pack = (medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"])
        if (None in pack[:2] or pack[0] <= 0 or pack !=
                (data["packQuantity"], data["packUnit"], data["baseUnit"])):
            raise InvalidDataError("The verified label pack and units must match the configured medicine.")
        printed = data["printedMrp"]
        if batch["mrp"] is not None and Decimal(str(batch["mrp"])) != printed and not data["correctRecordedMrp"]:
            raise DomainConflict("LOT_MRP_CONFLICT", "The printed MRP differs from the recorded MRP. Review and confirm the correction.")
        prior = conn.execute(
            "SELECT id, current_price_limit FROM lot_price_approvals WHERE batch_id = ? ORDER BY id DESC LIMIT 1",
            (batch_id,),
        ).fetchone()
        approval = conn.execute("""
            INSERT INTO lot_price_approvals (batch_id, printed_mrp, current_price_limit,
                pack_quantity, pack_unit, base_unit, source_reference, approved_by, approved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, utc_now())
        """, (batch_id, str(printed), str(data["currentPriceLimit"]) if data["currentPriceLimit"] is not None else None,
              *pack, data["sourceReference"], user_id)).lastrowid
        conn.execute("UPDATE medicine_batches SET mrp = ?, updated_at = utc_now() WHERE id = ?",
                     (str(printed), batch_id))
        record_event(conn, user_id, "lot.price_approved", "batch", batch_id,
                     before={"printedMrp": batch["mrp"], "approvalId": prior["id"] if prior else None,
                             "currentPriceLimit": prior["current_price_limit"] if prior else None},
                     after={"printedMrp": str(printed), "approvalId": approval,
                            "currentPriceLimit": str(data["currentPriceLimit"]) if data["currentPriceLimit"] is not None else None})
        return dto(conn.execute("SELECT * FROM lot_price_approvals WHERE id = ?", (approval,)).fetchone())


def allocate(connection, line):
    medicine = require_medicine(connection, line["medicineId"])
    mode = line.get("quantityMode", "pack")
    loose = mode == "loose"
    if medicine["catalogue_only"]:
        raise InvalidDataError("This medicine is unavailable for sale.")
    if loose and (not medicine["loose_sale_allowed"] or not medicine["base_unit"] or medicine["unit_selling_price"] is None):
        raise InvalidDataError(f"Configure loose sales and a unit price for {medicine['name']}.")
    size = pack_size(medicine)
    stock_per_item = 1 if loose else size
    remaining = line["quantity"]
    batches = connection.execute("""
        SELECT b.*, p.id AS approval_id, p.printed_mrp, p.current_price_limit,
               p.pack_quantity, p.pack_unit, p.base_unit
        FROM medicine_batches b LEFT JOIN lot_price_approvals p ON p.id = (
            SELECT id FROM lot_price_approvals WHERE batch_id = b.id ORDER BY id DESC LIMIT 1
        )
        WHERE b.medicine_id = ? AND b.quality_status = 'available' AND b.expiry_date >= ?
            AND b.stock_in_base_units >= ? ORDER BY b.expiry_date, b.id
    """, (medicine["id"], day(), stock_per_item))
    allocation = []
    for batch in batches:
        if batch["stock_in_base_units"] // size != batch["quantity_on_hand"]:
            raise ConflictError(f"Reconcile the pack stock for {medicine['name']} before selling it.")
        quantity = min(remaining, batch["stock_in_base_units"] // stock_per_item)
        allocation.append((batch, quantity))
        remaining -= quantity
        if not remaining:
            break
    if remaining:
        raise InsufficientStockError(f"Not enough available, unexpired stock for {medicine['name']}.")
    tax_rate = medicine["gst_rate"]
    if not isinstance(tax_rate, (int, float)) or not 0 <= tax_rate <= 100:
        raise InvalidDataError(f"Set a valid GST rate for {medicine['name']} before selling it.")
    price = medicine["unit_selling_price"] if loose else medicine["selling_price"]
    if not isinstance(price, (int, float)) or not 0 <= price <= 9_999_999_999.99:
        raise InvalidDataError(f"Set a valid selling price for {medicine['name']} before selling it.")
    price = amount(price)
    unit = medicine["base_unit"] if loose else medicine["package_unit"]
    priced = []
    for batch, quantity in allocation:
        approval_matches = (batch["approval_id"] is not None and batch["mrp"] == batch["printed_mrp"] and
                            (batch["pack_quantity"], batch["pack_unit"], batch["base_unit"]) ==
                            (medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"]))
        approval_id = batch["approval_id"] if approval_matches else None
        limit = Decimal(str(batch["mrp"])) if batch["mrp"] is not None else None
        if approval_matches and batch["current_price_limit"] is not None:
            limit = min(limit, Decimal(str(batch["current_price_limit"])))
        ceiling = None if limit is None else (limit / (size if loose else 1)).quantize(Decimal("0.01"), rounding=ROUND_DOWN)
        charged = min(price, ceiling) if ceiling is not None else price
        priced.append((batch, quantity, charged, ceiling, approval_id))
    total = sum(quantity * charged for _, quantity, charged, _, _ in priced)
    tax = amount(total * Decimal(str(tax_rate)) / (100 + Decimal(str(tax_rate))))
    return medicine, priced, tax_rate, total, tax, stock_per_item, unit, mode


def _quote_digest(value):
    return hmac.new(current_app.secret_key.encode() if isinstance(current_app.secret_key, str)
                    else current_app.secret_key, json.dumps(value, separators=(",", ":")).encode(),
                    hashlib.sha256).hexdigest()


def prepare_sale(conn, items, profile):
    prepared = [allocate(conn, line) for line in items]
    total = sum(line[3] for line in prepared)
    bounded_total(total, "Invoice total")
    tax = sum(line[4] for line in prepared)
    stock_signature = []
    document_type = profile["documentType"] if profile else "receipt"
    if document_type == "gst_local":
        if total >= Decimal("50000") or any(line[2] == 0 for line in prepared):
            raise DomainConflict("INVOICE_SCOPE_UNSUPPORTED",
                                 "The approved local GST profile supports taxable in-store retail sales below ₹50,000.")
        for medicine, *_ in prepared:
            if not re.fullmatch(r"(?:[0-9]{4}|[0-9]{6}|[0-9]{8})", (medicine["hsn_code"] or "").strip()):
                raise DomainConflict("INVOICE_HSN_REQUIRED", f"Review the HSN for {medicine['name']} before invoicing.")
    price_signature = [profile["id"] if profile else None]
    lines = []
    for medicine, batches, tax_rate, _, _, _, unit, mode in prepared:
        for batch, quantity, price, ceiling, approval_id in batches:
            stock_signature.append([medicine["id"], batch["id"], quantity, mode, unit])
            price_signature.append([approval_id, str(price), str(ceiling), tax_rate, medicine["hsn_code"]])
            lines.append({
                "medicineId": medicine["id"], "medicineName": medicine["name"],
                "batchNumber": batch["batch_number"], "expiryDate": batch["expiry_date"],
                "quantity": quantity, "unit": unit,
                "unitPrice": float(price), "unitPriceCeiling": float(ceiling) if ceiling is not None else None,
                "lineTotal": float(price * quantity),
            })
    quote = {
        "quoteId": f"{_quote_digest(stock_signature)}.{_quote_digest(price_signature)}",
        "subtotal": float(total - tax), "taxAmount": float(tax), "totalAmount": float(total),
        "documentType": document_type, "lines": lines,
    }
    return prepared, total, tax, quote


def preview_sale(items):
    conn = get_db_connection()
    with conn:
        conn.execute("BEGIN")
        return prepare_sale(conn, items, invoice_profile(conn))[3]


def create_sale(payload, user_id, operation_key):
    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, "sale", payload,
                                lambda: _create_sale(conn, payload, user_id))


def resolve_sale_intent(user_id, key):
    """Confirm the original invoice or atomically prevent this intent from posting."""
    with transaction() as conn:
        prior = conn.execute("""
            SELECT operation_type, result_json FROM write_operations WHERE user_id = ? AND operation_key = ?
        """, (user_id, key)).fetchone()
        if prior:
            if prior["operation_type"] == "sale":
                return {"outcome": "posted", "invoice": json.loads(prior["result_json"])}
            if prior["operation_type"] != "sale-cancelled":
                raise DomainConflict("OPERATION_KEY_CONFLICT", "This key belongs to a different operation.")
        else:
            conn.execute("""
                INSERT INTO write_operations (user_id, operation_key, operation_type, request_hash, result_json)
                VALUES (?, ?, 'sale-cancelled', '', '{}')
            """, (user_id, key))
        return {"outcome": "closed"}


def _create_sale(conn, payload, user_id):
    submitted_quote = payload.get("quoteId")
    if not submitted_quote:
        raise DomainConflict("SALE_QUOTE_REQUIRED", "Review the lot prices before posting this sale.")
    profile = invoice_profile(conn)
    prepared, total, tax, quote = prepare_sale(conn, payload["items"], profile)
    expected_stock, expected_price = quote["quoteId"].split(".")
    submitted_stock, submitted_price = submitted_quote.split(".")
    if not hmac.compare_digest(expected_stock, submitted_stock):
        raise DomainConflict("STOCK_CHANGED", "The allocated batches have changed. Review the updated sale preview.")
    if not hmac.compare_digest(expected_price, submitted_price):
        raise DomainConflict("STALE_PRICE", "The lot pricing has changed. Review the updated sale preview.")
    method = payload["paymentMethod"]
    paid = method != "Credit"
    prefix = conn.execute("SELECT invoice_prefix FROM store_settings ORDER BY id LIMIT 1").fetchone()
    number = next_number(conn, "sales", prefix[0] if prefix else "INV")
    cursor = conn.execute("""
        INSERT INTO sales (invoice_number, sale_date, customer_name, customer_phone, payment_method,
            payment_status, subtotal, tax_amount, total_amount, amount_paid, created_by_user_id, notes,
            document_type, invoice_profile_id, issued_amount_paid, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_now())
    """, (number, day(), payload["customerName"], payload["customerPhone"], method,
          "paid" if paid else "pending", str(total - tax), str(tax), str(total),
          str(total if paid else 0), user_id, payload["notes"], quote["documentType"],
          profile["id"] if profile else None, str(total if paid else 0)))
    sale_id = cursor.lastrowid
    tax_so_far = Decimal(0)
    for medicine, batches, tax_rate, line_total, line_tax, stock_per_item, unit, mode in prepared:
        cumulative = 0
        previous_tax = 0
        for batch, quantity, price, ceiling, approval_id in batches:
            gross = quantity * price
            cumulative += gross
            cumulative_tax = amount(line_tax * cumulative / line_total) if line_total else 0
            batch_tax = cumulative_tax - previous_tax
            previous_tax = cumulative_tax
            central, local = None, None
            if quote["documentType"] == "gst_local":
                central_value = amount((tax_so_far + batch_tax) / 2) - amount(tax_so_far / 2)
                central, local = str(central_value), str(batch_tax - central_value)
                tax_so_far += batch_tax
            conn.execute("""
                INSERT INTO sale_items (sale_id, medicine_id, medicine_batch_id, medicine_name_snapshot,
                    sku_snapshot, batch_number_snapshot, quantity, unit_price, tax_rate, tax_amount, line_total,
                    quantity_mode, unit_snapshot, lot_price_approval_id, unit_price_ceiling, hsn_snapshot, expiry_snapshot,
                    pack_quantity_snapshot, pack_unit_snapshot, base_unit_snapshot, cgst_amount, local_tax_amount)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (sale_id, medicine["id"], batch["id"], medicine["name"], medicine["sku"],
                  batch["batch_number"], quantity, str(price), tax_rate, str(batch_tax), str(gross), mode, unit,
                  approval_id, str(ceiling) if ceiling is not None else None,
                  (medicine["hsn_code"] or "").strip() or None, batch["expiry_date"],
                  medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"], central, local))
            units = quantity * stock_per_item
            remaining_units = batch["stock_in_base_units"] - units
            conn.execute("""
                UPDATE medicine_batches SET quantity_on_hand = ?,
                    stock_in_base_units = ?, updated_at = utc_now()
                WHERE id = ?
            """, (remaining_units // pack_size(medicine), remaining_units, batch["id"]))
            stock_movement(conn, batch["id"], "sale", -units, user_id, "sale", sale_id)
    return get_sale(sale_id)



def settle_credit(sale_id, method, user_id, operation_key):
    def record():
        invoice = conn.execute("SELECT * FROM sales WHERE id = ?", (sale_id,)).fetchone()
        if invoice is None:
            raise RecordNotFound("Invoice not found.")
        if invoice["payment_method"].lower() != "credit" or invoice["payment_status"].lower() not in ("pending", "partial"):
            raise ConflictError("Only unpaid Credit invoices can be cleared.")
        due = amount(invoice["total_amount"]) - amount(invoice["amount_paid"])
        if due < 0:
            raise ConflictError("This invoice has an invalid outstanding balance.")
        if due == 0 and payment_policy() == "enforce":
            raise ConflictError("Only invoices with a positive outstanding Credit balance can be settled.")
        conn.execute("INSERT INTO invoice_settlements (sale_id, amount, method, user_id, recorded_at) VALUES (?, ?, ?, ?, utc_now())",
                     (sale_id, str(due), method, user_id))
        conn.execute("UPDATE sales SET amount_paid = total_amount, payment_status = 'paid' WHERE id = ?", (sale_id,))
        if payment_policy() != "legacy":
            record_event(conn, user_id, "payment.credit_settled", "sale", sale_id,
                         before={"amountDue": str(due), "status": invoice["payment_status"]},
                         after={"amountDue": "0.00", "status": "paid", "method": method, "amount": str(due)})
        return get_sale(sale_id)

    with transaction() as conn:
        require_payment_access(conn, user_id, "payments.credit")
        return replayable_write(conn, user_id, operation_key, f"settle-credit:{sale_id}", {"method": method}, record)
