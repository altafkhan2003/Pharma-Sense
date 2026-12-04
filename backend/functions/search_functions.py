"""Search records in modules the current user can read."""
from database.db import get_db_connection
from .records import match_filter, match_rank, rows


def search_records(query, limit, permissions):
    medicine = ("name", "sku", "brand")
    invoice = ("invoice_number", "customer_name")
    return rows(get_db_connection().execute(f"""
        SELECT type, id, title, subtitle FROM (
          SELECT 'medicine' AS type, id, name AS title, sku AS subtitle, {match_rank(*medicine)} AS rank
          FROM medicines WHERE :inventory AND is_active = 1 AND {match_filter(*medicine)}
          UNION ALL
          SELECT 'invoice', id, customer_name, invoice_number || ' · ' || payment_status, {match_rank(*invoice)}
          FROM sales WHERE :sales AND {match_filter(*invoice)}
        ) ORDER BY rank, title COLLATE NOCASE, type, id LIMIT :limit
    """, {
        "inventory": "inventory.view" in permissions, "sales": "sales.view" in permissions,
        "search": query, "limit": limit,
    }))
