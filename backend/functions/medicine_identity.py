"""Owner-reviewed product identity for the pilot catalogue."""
import re
import sqlite3

from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import DomainConflict, InvalidDataError, RecordNotFound
from .pilot import phase5_enabled
from .records import dto

BARCODE = re.compile(r"[A-Z0-9][A-Z0-9-]{2,63}", re.ASCII)


def normalize_barcode(value):
    if value is None:
        return None
    code = value.strip().upper()
    if not BARCODE.fullmatch(code):
        raise InvalidDataError("Enter a pack barcode of 3–64 letters, digits or hyphens.")
    return code


def catalogue_identity_match(conn, query):
    """Prefer a reviewed exact barcode. Explicit barcode searches have no text fallback."""
    if not phase5_enabled():
        return False, None
    explicit = query.lower().startswith("barcode:")
    text = query[8:].strip() if explicit else query
    code = text.upper()
    match = (conn.execute("SELECT medicine_id FROM medicine_identities WHERE barcode = ?", (code,)).fetchone()
             if BARCODE.fullmatch(code) else None)
    return explicit or match is not None, match[0] if match else None


def get_identity(medicine_id):
    conn = get_db_connection()
    if not conn.execute("SELECT 1 FROM medicines WHERE id = ?", (medicine_id,)).fetchone():
        raise RecordNotFound("Medicine not found.")
    return dto(conn.execute("SELECT * FROM medicine_identities WHERE medicine_id = ?", (medicine_id,)).fetchone())


def approve_identity(medicine_id, payload, actor):
    with transaction() as conn:
        medicine = conn.execute("SELECT * FROM medicines WHERE id = ?", (medicine_id,)).fetchone()
        if medicine is None:
            raise RecordNotFound("Medicine not found.")
        current = get_identity(medicine_id)
        revision = current["revision"] if current else None
        if revision != payload["expectedRevision"]:
            raise DomainConflict("IDENTITY_CHANGED", "Reload the current identity before approving.")
        pack = (medicine["package_quantity"], medicine["package_unit"], medicine["base_unit"])
        if payload["barcode"] and (not medicine["is_active"] or medicine["catalogue_only"]
                                   or not pack[0] or not pack[1] or tuple(payload["pack"]) != pack):
            raise InvalidDataError("Verify the barcode against the active medicine's current pack and units.")
        next_revision = (revision or 0) + 1
        try:
            conn.execute("""
                INSERT INTO medicine_identities (medicine_id, strength, active_ingredient, barcode, revision,
                                                 source_reference, reviewed_by, reviewed_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, utc_now())
                ON CONFLICT(medicine_id) DO UPDATE SET
                    strength = excluded.strength, active_ingredient = excluded.active_ingredient,
                    barcode = excluded.barcode, revision = excluded.revision, source_reference = excluded.source_reference,
                    reviewed_by = excluded.reviewed_by, reviewed_at = excluded.reviewed_at
            """, (medicine_id, payload["strength"], payload["activeIngredient"], payload["barcode"],
                  next_revision, payload["sourceReference"], actor))
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise DomainConflict("BARCODE_IN_USE", "This barcode already identifies another medicine pack.") from error
        record_event(conn, actor, "catalogue.identity_approved", "medicine", medicine_id,
                     before={"revision": revision, "hasBarcode": bool(current and current["barcode"])},
                     after={"revision": next_revision, "hasBarcode": bool(payload["barcode"])})
        return get_identity(medicine_id)
