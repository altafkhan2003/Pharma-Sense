"""Search records in modules the current user can read."""
from database.db import get_db_connection
from .records import rows


def search_records(query, limit, permissions):
    text = f"%{query}%"
    return rows(get_db_connection().execute("""
        SELECT * FROM (
          SELECT 'medicine' AS type, id, name AS title, sku AS subtitle
          FROM medicines WHERE ? AND is_active = 1 AND (name LIKE ? OR brand LIKE ? OR sku LIKE ?)
          UNION ALL
          SELECT 'invoice', id, customer_name, invoice_number || ' · ' || payment_status
          FROM sales WHERE ? AND (invoice_number LIKE ? OR customer_name LIKE ?)
        ) ORDER BY title COLLATE NOCASE, type, id LIMIT ?
    """, ("inventory.view" in permissions, text, text, text, "sales.view" in permissions, text, text, limit)))
