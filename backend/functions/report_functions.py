"""Dashboard and report queries using the operational list definitions."""
from datetime import date, timedelta

from database.business_time import business_date
from database.db import get_db_connection
from .inventory_functions import inventory_summary, list_expiry_alerts, list_medicines
from .order_functions import ORDERS, SUPPLIER_DUE, list_purchase_orders
from .records import amount, date_bounds, page, range_conditions
from .sales_functions import CREDIT_DUE, INVOICE_AGE, filtered_invoices, list_sales


def get_dashboard_summary(filters, permissions):
    start, end = date_bounds(filters)
    result = inventory_summary(get_db_connection()) if "inventory.view" in permissions else {}
    if "sales.view" not in permissions:
        return result

    conn = get_db_connection()
    sales_total = conn.execute(f"""
        SELECT COALESCE(SUM(total_amount), 0)
        FROM sales
        WHERE {range_conditions('date(sale_date)', start, end)}
    """, {"start": start, "end": end}).fetchone()[0]

    chart_end = date.fromisoformat(end) if end else business_date()
    chart_start = chart_end - timedelta(days=6)
    if start:
        chart_start = max(chart_start, date.fromisoformat(start))
    weekly_totals = dict(conn.execute("""
        SELECT date(sale_date), SUM(total_amount)
        FROM sales WHERE date(sale_date) BETWEEN ? AND ?
        GROUP BY date(sale_date)
    """, (chart_start.isoformat(), chart_end.isoformat())))
    weekly_sales = []
    if weekly_totals:
        for offset in range((chart_end - chart_start).days + 1):
            day = chart_start + timedelta(days=offset)
            weekly_sales.append({"day": day.strftime("%a"), "amount": float(amount(weekly_totals.get(day.isoformat(), 0)))})

    return {**result, "salesTotal": float(amount(sales_total)), "weeklySales": weekly_sales}


def get_report(report_type, filters, page_number, page_size, detail=False):
    fetch = {
        "inventory": list_medicines, "expiry": list_expiry_alerts,
        "orders": list_purchase_orders, "sales": list_sales, "credit": credit_report,
        "supplier-due": supplier_due_report,
    }[report_type]
    if detail:
        fetch = {"inventory": stock_report, "orders": purchase_line_report, "sales": sales_line_report}.get(report_type, fetch)
    return fetch(filters, page_number, page_size)


def dashboard_chart(days, metric, permissions):
    sources = {
        "sales": ("sales.view", "sales", "date(sale_date)", "SUM(total_amount)"),
        "invoices": ("sales.view", "sales", "date(sale_date)", "COUNT(*)"),
        "movements": ("inventory.view", "stock_movements", "event_day(created_at)", "COUNT(*)"),
    }
    permission, table, date_field, aggregate = sources[metric]
    if permission not in permissions:
        return None
    today = business_date()
    start = today - timedelta(days=days - 1)
    counts = dict(get_db_connection().execute(f"""
        SELECT {date_field}, {aggregate} FROM {table}
        WHERE {date_field} BETWEEN ? AND ? GROUP BY {date_field}
    """, (start.isoformat(), today.isoformat())))
    return [{"day": when.isoformat(), "amount": float(amount(counts.get(when.isoformat(), 0)))}
            for when in (start + timedelta(days=offset) for offset in range(days))]


def stock_report(filters, number, size):
    return page(get_db_connection(), """
        SELECT m.id AS medicine_id, m.name AS medicine_name, m.sku, m.category,
            supplier.name AS supplier_name, b.batch_number, b.expiry_date, b.quality_status,
            COALESCE(b.quantity_on_hand, 0) AS quantity_on_hand,
            COALESCE(b.stock_in_base_units, 0) AS stock_in_base_units,
            COALESCE(b.stock_in_base_units % COALESCE(NULLIF(m.package_quantity, 0), 1), 0) AS loose_quantity,
            m.package_unit, m.base_unit
        FROM medicines m LEFT JOIN medicine_batches b ON b.medicine_id = m.id
        LEFT JOIN suppliers supplier ON supplier.id = b.supplier_id
        WHERE (:includeInactive OR m.is_active = 1)
            AND (:category IS NULL OR lower(m.category) = lower(:category))
            AND (:supplier = '' OR instr(lower(supplier.name), lower(:supplier)))
            AND (:q = '' OR instr(lower(m.name), lower(:q)) OR instr(lower(m.sku), lower(:q))
                 OR instr(lower(b.batch_number), lower(:q)))
            AND (:inStock IS NULL OR
                (COALESCE(b.quality_status = 'available' AND b.expiry_date >= business_day() AND b.stock_in_base_units > 0, 0)) = :inStock)
        ORDER BY m.name COLLATE NOCASE, m.id, b.expiry_date, b.id
    """, filters, number, size)


def sales_line_report(filters, number, size):
    invoices, args = filtered_invoices(filters)
    return page(get_db_connection(), f"""
        SELECT invoice.id AS sale_id, invoice.invoice_number, invoice.sale_date, invoice.customer_name,
            line.medicine_name_snapshot AS medicine_name, line.quantity, line.unit_snapshot,
            line.line_total, invoice.payment_method, invoice.settlement_method, invoice.payment_status
        FROM ({invoices}) invoice JOIN sale_items line ON line.sale_id = invoice.id
        WHERE (:medicineId IS NULL OR line.medicine_id = :medicineId)
            AND (:medicine = '' OR instr(lower(line.medicine_name_snapshot), lower(:medicine))
                 OR instr(lower(line.sku_snapshot), lower(:medicine)))
        ORDER BY invoice.id DESC, line.id
    """, args, number, size)


def credit_report(filters, number, size):
    invoices, args = filtered_invoices(filters)
    return page(get_db_connection(), f"""
        SELECT id, invoice_number, sale_date, customer_name, customer_phone,
            ROUND(total_amount - amount_paid, 2) AS amount_due, {INVOICE_AGE} AS age_days
        FROM ({invoices}) WHERE {CREDIT_DUE}
        ORDER BY id DESC
    """, args, number, size)


def supplier_due_report(filters, number, size):
    start, end = date_bounds(filters)
    conditions = f"""
        FROM ({ORDERS})
        WHERE {SUPPLIER_DUE}
          AND (:q = '' OR instr(lower(order_number), lower(:q)) OR instr(lower(supplier_name), lower(:q)))
          AND (:supplierId IS NULL OR supplier_id = :supplierId)
          AND (:supplier = '' OR instr(lower(supplier_name), lower(:supplier)))
          AND {range_conditions('order_date', start, end)}
    """
    args = {**filters, "start": start, "end": end}
    conn = get_db_connection()
    total, balance = conn.execute(f"SELECT COUNT(*), COALESCE(SUM(payable_balance), 0) {conditions}", args).fetchone()
    result = page(conn, f"""
        SELECT id, order_number, supplier_name, order_date, status, payable_amount, amount_paid,
               payable_balance AS amount_due, payable_approved_at, days_since_approval
        {conditions} ORDER BY id DESC
    """, args, number, size, total=total)
    return {**result, "summary": {"amountDue": float(amount(balance))}}


def purchase_line_report(filters, number, size):
    start, end = date_bounds(filters)
    return page(get_db_connection(), f"""
        SELECT o.order_number, o.order_date, o.supplier_name, m.name AS medicine_name,
            line.quantity_ordered, line.quantity_received, m.package_unit, line.unit_cost,
            line.line_total, CASE WHEN o.status = 'short_closed' THEN line.quantity_ordered - line.quantity_received
                ELSE 0 END AS quantity_short_closed, o.status, o.display_status, o.received_amount, o.payable_amount,
            o.amount_paid, o.payable_balance, o.payable_basis
        FROM ({ORDERS}) o JOIN purchase_order_items line ON line.purchase_order_id = o.id
        JOIN medicines m ON m.id = line.medicine_id
        WHERE (:q = '' OR instr(lower(o.order_number), lower(:q))
            OR instr(lower(o.supplier_name), lower(:q)) OR instr(lower(m.name), lower(:q)))
            AND (:status = 'all' OR :status IN (o.status, o.display_status)
                OR (:status = 'unpaid_received' AND o.status IN ('received','short_closed') AND o.payable_balance > 0))
            AND (:supplierId IS NULL OR o.supplier_id = :supplierId)
            AND (:supplier = '' OR instr(lower(o.supplier_name), lower(:supplier)))
            AND (:start IS NULL OR o.order_date >= :start) AND (:end IS NULL OR o.order_date <= :end)
        ORDER BY o.id DESC, line.id
    """, {**filters, "start": start, "end": end}, number, size)
