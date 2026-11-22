"""Search the catalogue and saved invoices."""
from database.db import get_db_connection
from .records import rows


def search_records(query, limit=10):
    text = f"%{query}%"
    return rows(get_db_connection().execute("""
        SELECT * FROM (
          SELECT 'medicine' AS type, id, name AS title, sku AS subtitle
          FROM medicines WHERE is_active = 1 AND (name LIKE ? OR brand LIKE ? OR sku LIKE ?)
          UNION ALL
          SELECT 'invoice', id, customer_name, invoice_number || ' · ' || payment_status
          FROM sales WHERE invoice_number LIKE ? OR customer_name LIKE ?
        ) ORDER BY title COLLATE NOCASE, type, id LIMIT ?
    """, (text, text, text, text, text, limit)))
