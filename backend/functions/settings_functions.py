"""Single-store profile configuration."""
import re

from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import DomainConflict, InvalidDataError
from .records import dto

FIELDS = {
    "storeName": "store_name", "ownerName": "owner_name", "licenseNumber": "license_number",
    "gstin": "gstin", "address": "address", "phone": "phone", "email": "email",
    "invoicePrefix": "invoice_prefix", "logoPath": "logo_path",
}


def get_store_settings():
    saved = dto(get_db_connection().execute("SELECT * FROM store_settings ORDER BY id LIMIT 1").fetchone())
    return saved or {"storeName": "PharmaSense", "invoicePrefix": "INV"}


def update_store_settings(payload, user_id=None):
    with transaction() as conn:
        current = get_store_settings()
        prefix = payload.get("invoicePrefix") or current["invoicePrefix"]
        if not re.fullmatch(r"[A-Za-z0-9-]{1,10}", prefix):
            raise InvalidDataError("Invoice prefix must contain only letters, digits, and hyphens.")
        values = {**payload, "invoicePrefix": prefix, "storeName": payload.get("storeName") or current["storeName"]}
        fields = tuple(FIELDS[key] for key in values)
        params = tuple(values.values())
        if "id" in current:
            conn.execute(
                f"UPDATE store_settings SET {', '.join(f'{field}=?' for field in fields)}, updated_at=utc_now() WHERE id=?",
                (*params, current["id"]),
            )
        else:
            conn.execute(f"INSERT INTO store_settings ({','.join(fields)},updated_at) VALUES ({','.join('?' for _ in fields)},utc_now())", params)
        saved = get_store_settings()
        changed = [key for key in values if current.get(key) != saved.get(key)]
        if changed or "id" not in current:
            record_event(conn, user_id, "settings.updated", "store_settings", saved["id"],
                         before={"profileExists": "id" in current},
                         after={"changedFields": changed, "profileExists": True})
        return saved


def invoice_profile(conn=None, profile_id=None):
    conn = conn or get_db_connection()
    row = conn.execute("""
        SELECT * FROM invoice_profiles
        WHERE (? IS NULL OR id = ?) ORDER BY id DESC LIMIT 1
    """, (profile_id, profile_id)).fetchone()
    return dto(row)


def approve_invoice_profile(payload, user_id):
    with transaction() as conn:
        current = invoice_profile(conn)
        if payload["previousProfileId"] != (current["id"] if current else None):
            raise DomainConflict("INVOICE_PROFILE_CHANGED", "Reload the current invoice profile before approving.")
        result = conn.execute("""
            INSERT INTO invoice_profiles (document_type, seller_name, address, gstin, license_number,
                phone, state_name, local_tax_label, source_reference, approved_by, approved_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, utc_now())
        """, (payload["documentType"], payload["sellerName"], payload["address"], payload["gstin"],
              payload["licenseNumber"], payload["phone"], payload["stateName"], payload["localTaxLabel"],
              payload["sourceReference"], user_id))
        record_event(conn, user_id, "settings.invoice_profile_approved", "invoice_profile", result.lastrowid,
                     before={"profileId": current["id"], "documentType": current["documentType"]} if current else None,
                     after={"profileId": result.lastrowid, "documentType": payload["documentType"]})
        return invoice_profile(conn, result.lastrowid)
