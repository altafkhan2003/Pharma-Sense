"""Dashboard and report queries."""
from datetime import date, timedelta

from database.db import get_db_connection
from .inventory_functions import list_medicines
from .order_functions import list_purchase_orders
from .sales_functions import list_sales


def get_dashboard_summary(filters):
    today = date.today()
    start = date.fromisoformat(filters["from"]) if filters.get("from") else None
    end = date.fromisoformat(filters["to"]) if filters.get("to") else None
    if start and end and start > end:
        raise ValueError("The dashboard start date must be on or before the end date.")

    conn = get_db_connection()
    inventory = conn.execute(
        """
        WITH stock AS (
            SELECT m.id, m.minimum_stock,
                   COALESCE(SUM(CASE WHEN b.expiry_date >= :today
                                     THEN b.quantity_on_hand ELSE 0 END), 0) AS packs,
                   MAX(CASE WHEN b.expiry_date BETWEEN :today AND :expiry_limit
                                 AND b.quantity_on_hand > 0 THEN 1 ELSE 0 END) AS expiring
            FROM medicines AS m
            LEFT JOIN medicine_batches AS b ON b.medicine_id = m.id
            WHERE m.is_active = 1
            GROUP BY m.id, m.minimum_stock
        )
        SELECT COUNT(*) AS totalMedicines,
               COUNT(CASE WHEN packs < minimum_stock THEN 1 END) AS lowStockCount,
               COUNT(CASE WHEN expiring = 1 THEN 1 END) AS expiringSoonCount
        FROM stock
        """,
        {"today": today.isoformat(), "expiry_limit": (today + timedelta(days=30)).isoformat()},
    ).fetchone()

    sales_total = conn.execute(
        """
        SELECT COALESCE(SUM(total_amount), 0)
        FROM sales
        WHERE (:start IS NULL OR date(sale_date) >= :start)
          AND (:end IS NULL OR date(sale_date) <= :end)
        """,
        {"start": start.isoformat() if start else None, "end": end.isoformat() if end else None},
    ).fetchone()[0]

    chart_end = end or today
    chart_start = chart_end - timedelta(days=6)
    if start:
        chart_start = max(chart_start, start)
    weekly_totals = dict(conn.execute(
        """
        SELECT date(sale_date), SUM(total_amount)
        FROM sales
        WHERE date(sale_date) BETWEEN ? AND ?
        GROUP BY date(sale_date)
        ORDER BY date(sale_date)
        """,
        (chart_start.isoformat(), chart_end.isoformat()),
    ).fetchall())
    weekly_sales = []
    if weekly_totals:
        for offset in range((chart_end - chart_start).days + 1):
            day = chart_start + timedelta(days=offset)
            weekly_sales.append({"day": day.strftime("%a"), "amount": weekly_totals.get(day.isoformat(), 0)})

    return {**dict(inventory), "salesTotal": sales_total, "weeklySales": weekly_sales}


def get_report(report_type, filters, page, page_size):
    filters = {**filters, "status": filters.get("status") or "all"}
    if report_type == "inventory":
        return list_medicines(filters, page, page_size)
    if report_type == "orders":
        return list_purchase_orders(filters, page, page_size)
    return list_sales({**filters, "paymentStatus": filters["status"]}, page, page_size)
