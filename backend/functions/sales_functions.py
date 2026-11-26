"""Invoice reads and atomic, first-expiry-first-out pack sales."""
from decimal import Decimal

from .write_operations import replayable_write
from database.db import get_db_connection, transaction
from .errors import ConflictError, InsufficientStockError, InvalidDataError
from .inventory_functions import pack_size, require_medicine, stock_movement
from .records import amount, bounded_total, date_bounds, day, dto, next_number, page, rows

INVOICES = """
    SELECT s.*, COALESCE((SELECT SUM(quantity) FROM sale_items WHERE sale_id = s.id),0) AS item_count
    FROM sales AS s
"""


def list_sales(filters, number, size):
    conn = get_db_connection()
    start, end = date_bounds(filters)
    text = f"%{filters.get('q', '')}%"
    status, method = filters.get("paymentStatus", "all"), filters.get("paymentMethod")
    query = f"""
        SELECT * FROM ({INVOICES})
        WHERE (invoice_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)
          AND (? = 'all' OR lower(payment_status) = lower(?))
          AND (? IS NULL OR lower(payment_method) = lower(?))
          AND (? IS NULL OR date(sale_date) >= ?) AND (? IS NULL OR date(sale_date) <= ?)
    """
    args = (text, text, text, status, status, method, method, start, start, end, end)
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
    remaining = line["quantity"]
    batches = connection.execute("""
        SELECT * FROM medicine_batches WHERE medicine_id = ? AND expiry_date >= ?
          AND quantity_on_hand > 0 ORDER BY expiry_date, id
    """, (medicine["id"], day()))
    allocation = []
    for batch in batches:
        if batch["stock_in_base_units"] != batch["quantity_on_hand"] * pack_size(medicine):
            raise ConflictError(f"Reconcile the pack stock for {medicine['name']} before selling it.")
        quantity = min(remaining, batch["quantity_on_hand"])
        allocation.append((batch, quantity))
        remaining -= quantity
        if not remaining:
            break
    if remaining:
        raise InsufficientStockError(f"Not enough unexpired stock for {medicine['name']}.")
    tax_rate = medicine["gst_rate"]
    if not isinstance(tax_rate, (int, float)) or not 0 <= tax_rate <= 100:
        raise InvalidDataError(f"Set a valid GST rate for {medicine['name']} before selling it.")
    price = medicine["selling_price"]
    if not isinstance(price, (int, float)) or not 0 <= price <= 9_999_999_999.99:
        raise InvalidDataError(f"Set a valid selling price for {medicine['name']} before selling it.")
    price = amount(price)
    total = price * line["quantity"]
    tax = amount(total * Decimal(str(tax_rate)) / (100 + Decimal(str(tax_rate))))
    return medicine, allocation, price, tax_rate, total, tax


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
    for medicine, batches, price, tax_rate, line_total, line_tax in prepared:
        cumulative = 0
        previous_tax = 0
        for batch, packs in batches:
            gross = packs * price
            cumulative += gross
            cumulative_tax = amount(line_tax * cumulative / line_total) if line_total else 0
            batch_tax = cumulative_tax - previous_tax
            previous_tax = cumulative_tax
            conn.execute("""
                INSERT INTO sale_items (sale_id, medicine_id, medicine_batch_id, medicine_name_snapshot,
                    sku_snapshot, batch_number_snapshot, quantity, unit_price, tax_rate, tax_amount, line_total)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (sale_id, medicine["id"], batch["id"], medicine["name"], medicine["sku"],
                  batch["batch_number"], packs, str(price), tax_rate, str(batch_tax), str(gross)))
            units = packs * pack_size(medicine)
            conn.execute("""
                UPDATE medicine_batches SET quantity_on_hand = quantity_on_hand - ?,
                    stock_in_base_units = stock_in_base_units - ?, updated_at = datetime('now')
                WHERE id = ?
            """, (packs, units, batch["id"]))
            stock_movement(conn, batch["id"], "sale", -units, user_id, "sale", sale_id)
    return get_sale(sale_id)
