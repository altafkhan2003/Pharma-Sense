"""Dashboard and report queries using the operational list definitions."""
from datetime import date, timedelta

from database.db import get_db_connection
from .inventory_functions import inventory_summary, list_expiry_alerts, list_medicines
from .order_functions import list_purchase_orders
from .records import amount, date_bounds
from .sales_functions import list_sales


def get_dashboard_summary(filters, permissions):
    start, end = date_bounds(filters)
    result = inventory_summary(get_db_connection()) if "inventory.view" in permissions else {}
    if "sales.view" not in permissions:
        return result

    conn = get_db_connection()
    sales_total = conn.execute("""
        SELECT COALESCE(SUM(total_amount), 0)
        FROM sales
        WHERE (? IS NULL OR date(sale_date) >= ?)
          AND (? IS NULL OR date(sale_date) <= ?)
    """, (start, start, end, end)).fetchone()[0]

    chart_end = date.fromisoformat(end) if end else date.today()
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


def get_report(report_type, filters, page, page_size):
    fetch = {
        "inventory": list_medicines, "expiry": list_expiry_alerts,
        "orders": list_purchase_orders, "sales": list_sales,
    }[report_type]
    return fetch(filters, page, page_size)
