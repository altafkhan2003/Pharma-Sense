"""Store accounts, permissions and session revocation."""
import hmac
import json
import sqlite3
import secrets
import time

from flask import current_app
from werkzeug.security import generate_password_hash

from database.db import get_db_connection, row_to_dict, store_identity, transaction
from database import shop_registry
from .admin_audit import record_event
from .errors import ConflictError, InvalidDataError, OwnerAlreadyExists, RecordNotFound
from .pilot import payment_pilot_active, payment_policy, phase5_enabled
from .permissions import ALL_PERMISSIONS, PAYMENT_PERMISSIONS, effective_permissions
from .records import page

PUBLIC_COLUMNS = "id, full_name, email, phone, role, status, permissions_json, email_verified_at"
SESSION_COLUMNS = f"{PUBLIC_COLUMNS}, session_version"


def public_user(user):
    return {
        "id": user["id"], "fullName": user["full_name"], "email": user["email"],
        "phone": user["phone"], "role": user["role"], "status": user["status"].lower(),
        "permissions": effective_permissions(user),
        "emailVerified": user["email_verified_at"] is not None,
    }


def owner_exists(connection=None):
    connection = connection or get_db_connection()
    return connection.execute("SELECT 1 FROM users WHERE role = 'owner' LIMIT 1").fetchone() is not None


def create_user(full_name, email, password_hash, phone, role="owner", permissions=None, creator=None):
    with transaction(accounts=True) as connection:
        return insert_user(connection, full_name, email, password_hash, phone, role, permissions, creator)


def insert_user(connection, full_name, email, password_hash, phone, role, permissions=None, creator=None, verified_at=None):
    if role == "owner" and owner_exists(connection):
        raise OwnerAlreadyExists("An administrator account already exists. Sign in to continue.")
    if role == "staff" and permissions is None:
        permissions = []
    validate_payment_grant_change(permissions or (), ())
    check_email(connection, email)
    try:
        cursor = connection.execute("""
            INSERT INTO users (full_name, email, password_hash, phone, role, permissions_json, created_by_user_id, email_verified_at, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, utc_now())
        """, (full_name, email.lower(), password_hash, phone, role,
              None if permissions is None else json.dumps(permissions), creator, verified_at))
        if shop_registry.enabled():
            connection.execute("INSERT INTO registry.accounts (email, shop_id, user_id) VALUES (?, ?, ?)",
                               (email.lower(), store_identity(connection), cursor.lastrowid))
    except sqlite3.IntegrityError as error:
        if error.sqlite_errorcode not in (sqlite3.SQLITE_CONSTRAINT_UNIQUE, sqlite3.SQLITE_CONSTRAINT_PRIMARYKEY):
            raise
        raise ConflictError("An account already exists for this email.") from error
    user = get_user_by_id(cursor.lastrowid)
    record_event(connection, creator, "account.created", "user", user["id"], after=account_summary(user))
    return public_user(user)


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


def start_session(user):
    now = int(time.time())
    session_id = secrets.token_urlsafe(32)
    with transaction() as connection:
        # Do not mint a session if an owner or recovery operation altered the account
        # after the password was checked.
        current = get_user_by_id(user["id"])
        if not current or current["session_version"] != user["session_version"]:
            return None
        connection.execute("DELETE FROM auth_sessions WHERE expires_at <= ? OR last_seen_at <= ?",
                           (now, now - current_app.config["AUTH_IDLE_SECONDS"]))
        connection.execute("""
            INSERT INTO auth_sessions (id, user_id, session_version, expires_at, last_seen_at)
            VALUES (?, ?, ?, ?, ?)
        """, (session_id, user["id"], user["session_version"],
              now + current_app.config["AUTH_TOKEN_MAX_AGE_SECONDS"], now))
        connection.execute("UPDATE users SET last_login_at = utc_now() WHERE id = ?", (user["id"],))
    return session_id


def session_user(session_id, user_id, version, *, touch):
    connection = get_db_connection()
    now = int(time.time())
    oldest = now - current_app.config["AUTH_IDLE_SECONDS"]
    user = connection.execute(f"""
        SELECT {', '.join('u.' + column for column in SESSION_COLUMNS.split(', '))}, session.last_seen_at
        FROM auth_sessions session JOIN users u ON u.id = session.user_id
        WHERE session.id = ? AND u.id = ? AND lower(u.status) = 'active'
            AND u.session_version = ? AND session.session_version = u.session_version
            AND session.expires_at > ? AND session.last_seen_at > ?
    """, (session_id, user_id, version, now, oldest)).fetchone()
    if user is None:
        return None
    if touch and user["last_seen_at"] < now:
        with transaction() as connection:
            updated = connection.execute("""
                UPDATE auth_sessions SET last_seen_at = MAX(last_seen_at, ?)
                WHERE id = ? AND expires_at > ? AND last_seen_at > ?
            """, (now, session_id, now, oldest)).rowcount
            if not updated:
                return None
    return row_to_dict(user)


def end_session(session_id):
    with transaction() as connection:
        connection.execute("DELETE FROM auth_sessions WHERE id = ?", (session_id,))


def session_profile(user):
    connection = get_db_connection()
    settings = connection.execute("SELECT store_name FROM store_settings ORDER BY id LIMIT 1").fetchone()
    if not settings and shop_registry.enabled():
        settings = connection.execute("SELECT full_name FROM users WHERE role = 'owner' ORDER BY id LIMIT 1").fetchone()
    return {**public_user(user), "storeId": store_identity(connection),
            "storeName": settings[0] if settings else None,
            "phase5Enabled": phase5_enabled(), "paymentPolicy": payment_policy()}


def list_users(query, number, size):
    text = f"%{query}%"
    result = page(get_db_connection(), f"""
        SELECT {PUBLIC_COLUMNS} FROM users
        WHERE full_name LIKE ? OR email LIKE ? OR phone LIKE ?
        ORDER BY full_name COLLATE NOCASE, id
    """, (text, text, text), number, size)
    result["items"] = [public_user({
        **user, "full_name": user["fullName"], "permissions_json": user["permissionsJson"],
        "email_verified_at": user["emailVerifiedAt"],
    }) for user in result["items"]]
    return result


def validate_payment_grant_change(grants, previous):
    additions = set(grants) - set(previous)
    if additions.intersection(PAYMENT_PERMISSIONS) and not payment_pilot_active():
        raise InvalidDataError("Payment grants can be assigned during pilot payment preparation or enforcement.")


def account_summary(user):
    return {
        "role": user["role"], "status": user["status"].lower(),
        "grantMode": "owner" if user["role"] == "owner" else (
            "legacy-full" if user["permissions_json"] is None else "explicit"
        ),
        "permissions": [name for name in ALL_PERMISSIONS if name in effective_permissions(user)],
        "emailVerified": user["email_verified_at"] is not None,
    }


def update_user(user_id, changes, actor=None):
    with transaction(accounts="email" in changes) as connection:
        user = connection.execute(f"SELECT {SESSION_COLUMNS} FROM users WHERE id = ?", (user_id,)).fetchone()
        if user is None:
            raise RecordNotFound("Account not found.")
        if "email" in changes:
            check_email(connection, changes["email"], user_id)
            if changes["email"].lower() != user["email"].lower():
                changes = {**changes, "email_verified_at": None}
        if "permissions_json" in changes:
            if user["role"] == "owner":
                raise ConflictError("Owners always have all permissions.")
            grants = json.loads(changes["permissions_json"])
            previous = effective_permissions(user)
            validate_payment_grant_change(grants, previous)
            if not payment_pilot_active():
                # Keep grants staged for the pilot even if the legacy interface is in use.
                preserved = set(previous).intersection(PAYMENT_PERMISSIONS)
                changes = {**changes, "permissions_json": json.dumps([name for name in ALL_PERMISSIONS
                           if name in grants or name in preserved])}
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
                UPDATE users SET {', '.join(f'{key} = ?' for key in changes)}, updated_at = utc_now()
                WHERE id = ?
            """, (*changes.values(), user_id))
            if "email" in changes and shop_registry.enabled():
                updated_index = connection.execute("""
                    UPDATE registry.accounts SET email = ?
                    WHERE shop_id = ? AND user_id = ? AND email = ?
                """, (changes["email"], store_identity(connection), user_id, user["email"])).rowcount
                if updated_index != 1:
                    raise shop_registry.RegistryUnavailable("The account directory is out of sync.")
        except sqlite3.IntegrityError as error:
            if error.sqlite_errorcode not in (sqlite3.SQLITE_CONSTRAINT_UNIQUE, sqlite3.SQLITE_CONSTRAINT_PRIMARYKEY):
                raise
            raise ConflictError("An account already exists for this email.") from error
        if status_changed or "password_hash" in changes:
            connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", (user_id,))
        if status_changed or {"email", "password_hash"} & changes.keys():
            connection.execute("DELETE FROM password_reset_otps WHERE email = ?", (user["email"],))
        updated = connection.execute(f"SELECT {PUBLIC_COLUMNS} FROM users WHERE id = ?", (user_id,)).fetchone()
        before, after = account_summary(user), account_summary(updated)
        profile_changes = [key for key in ("full_name", "email", "phone") if updated[key] != user[key]]
        if before != after or profile_changes:
            record_event(connection, actor, "account.updated", "user", user_id,
                         before=before, after={**after, "changedProfileFields": profile_changes})
        if "password_hash" in changes:
            record_event(connection, actor, "account.password_reset", "user", user_id,
                         after={"sessionsRevoked": True})
        return public_user(updated)


# Password-reset OTP helpers. These functions own all SQL for this feature.
def store_password_reset_otp(email, otp_hash, now, expires_at, cooldown_seconds=60):
    """Store a new OTP unless the same address requested one too recently."""
    normalized_email = email.strip().lower()
    with transaction() as connection:
        user = connection.execute(
            "SELECT 1 FROM users WHERE email = ? COLLATE NOCASE AND lower(status) = 'active' LIMIT 1",
            (normalized_email,),
        ).fetchone()
        if user is None:
            return False

        previous = connection.execute(
            "SELECT created_at FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
            (normalized_email,),
        ).fetchone()
        if previous and int(previous["created_at"]) > now - cooldown_seconds:
            return False

        connection.execute("""
            INSERT INTO password_reset_otps (email, otp_hash, expires_at, attempts, created_at)
            VALUES (?, ?, ?, 0, ?)
            ON CONFLICT(email) DO UPDATE SET
                otp_hash = excluded.otp_hash,
                expires_at = excluded.expires_at,
                attempts = 0,
                created_at = excluded.created_at
        """, (normalized_email, otp_hash, expires_at, now))
    return True


def delete_password_reset_otp(email, otp_hash):
    """Remove a just-created code if Gmail delivery failed."""
    with transaction() as connection:
        connection.execute(
            "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE AND otp_hash = ?",
            (email.strip().lower(), otp_hash),
        )


def complete_password_reset(email, otp_hash, new_password, now, max_attempts=5):
    """Validate and consume an OTP, then change the password atomically."""
    normalized_email = email.strip().lower()
    with transaction() as connection:
        otp_row = connection.execute("""
            SELECT otp_hash, expires_at, attempts
            FROM password_reset_otps
            WHERE email = ? COLLATE NOCASE
        """, (normalized_email,)).fetchone()
        if otp_row is None:
            return "invalid"

        if int(otp_row["expires_at"]) <= now:
            connection.execute(
                "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
                (normalized_email,),
            )
            return "expired"

        attempts = int(otp_row["attempts"])
        if attempts >= max_attempts:
            connection.execute(
                "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
                (normalized_email,),
            )
            return "locked"

        if not hmac.compare_digest(str(otp_row["otp_hash"]), str(otp_hash)):
            attempts += 1
            if attempts >= max_attempts:
                connection.execute(
                    "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
                    (normalized_email,),
                )
                return "locked"
            connection.execute(
                "UPDATE password_reset_otps SET attempts = ? WHERE email = ? COLLATE NOCASE",
                (attempts, normalized_email),
            )
            return "invalid"

        user = connection.execute(
            "SELECT id FROM users WHERE email = ? COLLATE NOCASE AND lower(status) = 'active' LIMIT 1",
            (normalized_email,),
        ).fetchone()
        if user is None:
            connection.execute(
                "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
                (normalized_email,),
            )
            return "invalid"

        connection.execute("""
            UPDATE users
            SET password_hash = ?, session_version = session_version + 1,
                updated_at = utc_now()
            WHERE id = ?
        """, (generate_password_hash(new_password), user["id"]))
        connection.execute("DELETE FROM auth_sessions WHERE user_id = ?", (user["id"],))
        record_event(connection, user["id"], "account.recovery_completed", "user", user["id"],
                     after={"sessionsRevoked": True})
        connection.execute(
            "DELETE FROM password_reset_otps WHERE email = ? COLLATE NOCASE",
            (normalized_email,),
        )
    return "success"
