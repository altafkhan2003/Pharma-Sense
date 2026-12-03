"""Invoice reads and atomic, first-expiry-first-out pack sales."""
from decimal import Decimal

from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .errors import ConflictError, InsufficientStockError, InvalidDataError, RecordNotFound
from .inventory_functions import pack_size, require_medicine, stock_movement
from .records import amount, bounded_total, date_bounds, day, dto, next_number, page, rows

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
        "method": filters.get("paymentMethod"), "from": start, "to": end,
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
          AND (:from IS NULL OR date(sale_date) >= :from) AND (:to IS NULL OR date(sale_date) <= :to)
          AND (:minAmount IS NULL OR total_amount >= :minAmount)
          AND (:maxAmount IS NULL OR total_amount <= :maxAmount)
    """
    return query, values


def list_sales(filters, number, size):
    conn = get_db_connection()
    query, args = filtered_invoices(filters)
    result = page(conn, f"{query} ORDER BY id DESC", args, number, size)
    totals = conn.execute(f"""
        SELECT COALESCE(SUM(total_amount),0), COALESCE(AVG(total_amount),0),
               COALESCE(SUM(total_amount - amount_paid),0) FROM ({query})
    """, args).fetchone()
    return {**result, "summary": dict(zip(("totalAmount", "averageInvoice", "amountDue"), map(lambda n: float(amount(n)), totals)))}


def get_sale(sale_id):
    conn = get_db_connection()
    invoice = dto(conn.execute(f"SELECT * FROM ({INVOICES}) WHERE id = ?", (sale_id,)).fetchone())
    if invoice:
        invoice["lines"] = rows(conn.execute("""
            SELECT *, medicine_name_snapshot AS medicine_name, sku_snapshot AS sku,
                      batch_number_snapshot AS batch_number FROM sale_items WHERE sale_id = ? ORDER BY id
        """, (sale_id,)))
    return invoice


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
        SELECT * FROM medicine_batches WHERE medicine_id = ? AND expiry_date >= ?
          AND stock_in_base_units >= ? ORDER BY expiry_date, id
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
        raise InsufficientStockError(f"Not enough unexpired stock for {medicine['name']}.")
    tax_rate = medicine["gst_rate"]
    if not isinstance(tax_rate, (int, float)) or not 0 <= tax_rate <= 100:
        raise InvalidDataError(f"Set a valid GST rate for {medicine['name']} before selling it.")
    price = medicine["unit_selling_price"] if loose else medicine["selling_price"]
    if not isinstance(price, (int, float)) or not 0 <= price <= 9_999_999_999.99:
        raise InvalidDataError(f"Set a valid selling price for {medicine['name']} before selling it.")
    price = amount(price)
    total = price * line["quantity"]
    tax = amount(total * Decimal(str(tax_rate)) / (100 + Decimal(str(tax_rate))))
    unit = medicine["base_unit"] if loose else medicine["package_unit"] or medicine["unit"]
    return medicine, allocation, price, tax_rate, total, tax, stock_per_item, unit, mode


def create_sale(payload, user_id, operation_key):
    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, "sale", payload,
                                lambda: _create_sale(conn, payload, user_id))


def _create_sale(conn, payload, user_id):
    prepared = [allocate(conn, line) for line in payload["items"]]
    total = sum(line[4] for line in prepared)
    bounded_total(total, "Invoice total")
    tax = sum(line[5] for line in prepared)
    method = payload["paymentMethod"]
    paid = method != "Credit"
    prefix = conn.execute("SELECT invoice_prefix FROM store_settings ORDER BY id LIMIT 1").fetchone()
    number = next_number(conn, "sales", prefix[0] if prefix else "INV")
    cursor = conn.execute("""
        INSERT INTO sales (invoice_number, sale_date, customer_name, customer_phone, payment_method,
            payment_status, subtotal, tax_amount, total_amount, amount_paid, created_by_user_id, notes)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    """, (number, day(), payload["customerName"], payload["customerPhone"], method,
          "paid" if paid else "pending", str(total - tax), str(tax), str(total),
          str(total if paid else 0), user_id, payload["notes"]))
    sale_id = cursor.lastrowid
    for medicine, batches, price, tax_rate, line_total, line_tax, stock_per_item, unit, mode in prepared:
        cumulative = 0
        previous_tax = 0
        for batch, quantity in batches:
            gross = quantity * price
            cumulative += gross
            cumulative_tax = amount(line_tax * cumulative / line_total) if line_total else 0
            batch_tax = cumulative_tax - previous_tax
            previous_tax = cumulative_tax
            conn.execute("""
                INSERT INTO sale_items (sale_id, medicine_id, medicine_batch_id, medicine_name_snapshot,
                    sku_snapshot, batch_number_snapshot, quantity, unit_price, tax_rate, tax_amount, line_total,
                    quantity_mode, unit_snapshot)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (sale_id, medicine["id"], batch["id"], medicine["name"], medicine["sku"],
                  batch["batch_number"], quantity, str(price), tax_rate, str(batch_tax), str(gross), mode, unit))
            units = quantity * stock_per_item
            remaining_units = batch["stock_in_base_units"] - units
            conn.execute("""
                UPDATE medicine_batches SET quantity_on_hand = ?,
                    stock_in_base_units = ?, updated_at = datetime('now')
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
        conn.execute("INSERT INTO invoice_settlements (sale_id, amount, method, user_id) VALUES (?, ?, ?, ?)",
                     (sale_id, str(due), method, user_id))
        conn.execute("UPDATE sales SET amount_paid = total_amount, payment_status = 'paid' WHERE id = ?", (sale_id,))
        return get_sale(sale_id)

    with transaction() as conn:
        return replayable_write(conn, user_id, operation_key, f"settle-credit:{sale_id}", {"method": method}, record)
