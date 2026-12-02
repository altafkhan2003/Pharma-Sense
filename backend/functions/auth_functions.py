"""Store accounts, permissions and session revocation."""
import json
import sqlite3

from database.db import get_db_connection, row_to_dict, transaction
from .errors import ConflictError, RecordNotFound
from .permissions import effective_permissions
from .records import page

PUBLIC_COLUMNS = "id, full_name, email, phone, role, status, permissions_json"
SESSION_COLUMNS = f"{PUBLIC_COLUMNS}, session_version"


def public_user(user):
    return {
        "id": user["id"], "fullName": user["full_name"], "email": user["email"],
        "phone": user["phone"], "role": user["role"], "status": user["status"].lower(),
        "permissions": effective_permissions(user),
    }


def create_user(full_name, email, password_hash, phone, role="owner", permissions=None, creator=None):
    with transaction() as connection:
        check_email(connection, email)
        try:
            cursor = connection.execute("""
                INSERT INTO users (full_name, email, password_hash, phone, role, permissions_json, created_by_user_id)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            """, (full_name, email.lower(), password_hash, phone, role,
                  None if permissions is None else json.dumps(permissions), creator))
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("An account already exists for this email.") from error
        return public_user(get_user_by_id(cursor.lastrowid))


def check_email(connection, email, user_id=None):
    if connection.execute("""
        SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND (? IS NULL OR id <> ?) LIMIT 1
    """, (email, user_id, user_id)).fetchone():
        raise ConflictError("An account already exists for this email.")


def get_user_by_email(email):
    return row_to_dict(get_db_connection().execute(
        f"SELECT {SESSION_COLUMNS}, password_hash FROM users WHERE email = ? COLLATE NOCASE ORDER BY id LIMIT 1", (email.lower(),)
    ).fetchone())


def get_user_by_id(user_id):
    return row_to_dict(get_db_connection().execute(
        f"SELECT {SESSION_COLUMNS} FROM users WHERE id = ? AND lower(status) = 'active'", (user_id,)
    ).fetchone())


def set_last_login(user_id):
    with transaction() as connection:
        connection.execute("UPDATE users SET last_login_at = datetime('now','localtime') WHERE id = ?", (user_id,))


def list_users(query, number, size):
    text = f"%{query}%"
    result = page(get_db_connection(), f"""
        SELECT {PUBLIC_COLUMNS} FROM users
        WHERE full_name LIKE ? OR email LIKE ? OR phone LIKE ?
        ORDER BY full_name COLLATE NOCASE, id
    """, (text, text, text), number, size)
    result["items"] = [public_user({**user, "full_name": user["fullName"], "permissions_json": user["permissionsJson"]})
                       for user in result["items"]]
    return result


def update_user(user_id, changes):
    with transaction() as connection:
        user = connection.execute(f"SELECT {SESSION_COLUMNS} FROM users WHERE id = ?", (user_id,)).fetchone()
        if user is None:
            raise RecordNotFound("Account not found.")
        if "email" in changes:
            check_email(connection, changes["email"], user_id)
        if "permissions_json" in changes and user["role"] == "owner":
            raise ConflictError("Owners always have all permissions.")
        disabling = changes.get("status") == "inactive" and user["status"].lower() == "active"
        if disabling and user["role"] == "owner" and not connection.execute("""
            SELECT 1 FROM users WHERE role = 'owner' AND lower(status) = 'active' AND id <> ? LIMIT 1
        """, (user_id,)).fetchone():
            raise ConflictError("Keep at least one active owner for the store.")
        status_changed = "status" in changes and changes["status"] != user["status"].lower()
        if status_changed or "password_hash" in changes:
            changes = {**changes, "session_version": user["session_version"] + 1}
        try:
            connection.execute(f"""
                UPDATE users SET {', '.join(f'{key} = ?' for key in changes)}, updated_at = datetime('now','localtime')
                WHERE id = ?
            """, (*changes.values(), user_id))
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode != sqlite3.SQLITE_CONSTRAINT_UNIQUE:
                raise
            raise ConflictError("An account already exists for this email.") from error
        return public_user(connection.execute(f"SELECT {PUBLIC_COLUMNS} FROM users WHERE id = ?", (user_id,)).fetchone())
