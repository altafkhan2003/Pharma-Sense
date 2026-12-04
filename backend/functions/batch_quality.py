"""Quarantine and disposal transactions for the pilot store."""
from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import DomainConflict, RecordNotFound
from .inventory_functions import stock_movement
from .records import day, dto, page
from .write_operations import replayable_write


def record_quality(batch_id, payload, actor, key):
    with transaction() as conn:
        return replayable_write(conn, actor, key, f"batch-quality:{batch_id}", payload,
                                lambda: apply_quality(conn, batch_id, payload, actor))


def apply_quality(conn, batch_id, payload, actor):
    batch = conn.execute("SELECT * FROM medicine_batches WHERE id = ?", (batch_id,)).fetchone()
    if batch is None:
        raise RecordNotFound("Batch not found.")
    state, units = batch["quality_status"], batch["stock_in_base_units"]
    latest = conn.execute("""
        SELECT id, hold_kind FROM batch_quality_events WHERE batch_id = ? ORDER BY id DESC LIMIT 1
    """, (batch_id,)).fetchone()
    if (state, units, latest["id"] if latest else None) != (
        payload["expectedStatus"], payload["expectedUnits"], payload["expectedEventId"]
    ):
        raise DomainConflict("BATCH_QUALITY_CHANGED", "Review the current batch status and quantity before continuing.")

    action = payload["action"]
    kind = payload.get("holdKind")
    if action == "hold" and state == "available":
        if kind == "expired" and batch["expiry_date"] >= day():
            raise DomainConflict("BATCH_NOT_EXPIRED", "Use the quality or recall hold reason for an unexpired batch.")
        next_state, remaining = "held", units
    elif state == "held" and action in ("hold", "release", "dispose"):
        previous_kind = latest["hold_kind"] if latest else None
        if action == "release":
            if previous_kind != "quality" or batch["expiry_date"] < day():
                raise DomainConflict("BATCH_RELEASE_BLOCKED", "Only unexpired batches held for quality review can be released.")
            kind = previous_kind
            next_state, remaining = "available", units
        elif action == "dispose":
            kind = previous_kind or "quality"
            next_state, remaining = "disposed", 0
        elif kind == "recall" and previous_kind != "recall":
            action = "recall"
            next_state, remaining = "held", units
        else:
            raise DomainConflict("BATCH_QUALITY_TRANSITION", "This action is unavailable for the current batch.")
    else:
        raise DomainConflict("BATCH_QUALITY_TRANSITION", "This action is unavailable for the current batch.")

    event = conn.execute("""
        INSERT INTO batch_quality_events (batch_id, actor_id, action, hold_kind, source_reference,
                                         units_before, units_after, recorded_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, utc_now())
    """, (batch_id, actor, action, kind, payload["sourceReference"], units, remaining)).lastrowid
    if action == "dispose":
        conn.execute("""
            UPDATE medicine_batches SET quality_status = ?, quantity_on_hand = 0,
                stock_in_base_units = 0, updated_at = utc_now() WHERE id = ?
        """, (next_state, batch_id))
        if units:
            stock_movement(conn, batch_id, "disposal", -units, actor, "batch_quality", event)
    else:
        conn.execute("UPDATE medicine_batches SET quality_status = ?, updated_at = utc_now() WHERE id = ?",
                     (next_state, batch_id))
    record_event(conn, actor, f"batch.{action}", "batch", batch_id,
                 before={"qualityStatus": state, "baseUnits": units},
                 after={"qualityStatus": next_state, "baseUnits": remaining, "holdKind": kind, "eventId": event})
    return dto(conn.execute("""
        SELECT id, quality_status, quantity_on_hand, stock_in_base_units FROM medicine_batches WHERE id = ?
    """, (batch_id,)).fetchone())


def quality_history(batch_id, number, size):
    return page(get_db_connection(), "SELECT * FROM batch_quality_events WHERE batch_id = ? ORDER BY id DESC",
                (batch_id,), number, size)
