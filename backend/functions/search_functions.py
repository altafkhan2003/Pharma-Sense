"""Search records in modules the current user can read."""
from database.db import get_db_connection
from .records import match_rank, rows


def search_records(query, limit, permissions):
    medicine_rank = match_rank("name", "sku", "brand")
    invoice_rank = match_rank("invoice_number", "customer_name")
    return rows(get_db_connection().execute(f"""
        SELECT type, id, title, subtitle FROM (
          SELECT 'medicine' AS type, id, name AS title, sku AS subtitle, {medicine_rank} AS rank
          FROM medicines WHERE :inventory AND is_active = 1
          UNION ALL
          SELECT 'invoice', id, customer_name, invoice_number || ' · ' || payment_status, {invoice_rank}
          FROM sales WHERE :sales
        ) WHERE rank < 3 ORDER BY rank, title COLLATE NOCASE, type, id LIMIT :limit
    """, {
        "inventory": "inventory.view" in permissions, "sales": "sales.view" in permissions,
        "search": query, "limit": limit,
    }))
