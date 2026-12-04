"""Record administrative changes with deliberately limited event summaries."""
import json

from database.db import get_db_connection
from .records import page


def record_event(conn, actor, action, target_type, target_id, *, before=None, after=None):
    conn.execute("""
        INSERT INTO admin_audit (occurred_at, actor_id, action, target_type, target_id, before_json, after_json)
        VALUES (utc_now(), ?, ?, ?, ?, ?, ?)
    """, (actor, action, target_type, target_id, json.dumps(before or {}), json.dumps(after or {})))


def list_events(number, size):
    result = page(get_db_connection(), "SELECT * FROM admin_audit ORDER BY id DESC", (), number, size)
    for item in result["items"]:
        item["before"] = json.loads(item.pop("beforeJson"))
        item["after"] = json.loads(item.pop("afterJson"))
    return result
