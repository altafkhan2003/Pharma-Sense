"""Public registration of an owner and a new, empty shop."""
from contextlib import closing
import hmac
from pathlib import Path
import re
import secrets
import time

from flask import current_app, g

from database import shop_registry
from database.db import close_db_connection, get_db_connection, select_shop, store_identity, transaction
from database.initialize import initialize
from database.migrations import open_existing
import email_service
from functions.auth_functions import insert_user
from functions.auth_limits import admit_attempt
from functions.errors import ConflictError, InvalidDataError
from .common import account_email, failure, password_hash, required_string, success
from .verification import digest


def unavailable():
    return failure("SHOP_SIGNUP_DISABLED", "Shop registration is currently unavailable.", 403)


def limited(retry):
    response, status = failure("AUTH_RATE_LIMITED", "Wait before trying shop registration again.", 429)
    response.headers["Retry-After"] = str(retry)
    return response, status


def request_signup(data):
    if not shop_registry.signup_enabled():
        return unavailable()
    email = account_email(data)
    shop_name = required_string(data, "shopName", "Shop name", 120)
    full_name = required_string(data, "fullName", "Name", 120)
    now = int(time.time())
    allowed, retry = admit_attempt("shop-send", "shop-resend", account=email, now=now)
    if not allowed:
        return limited(retry)
    hashed = password_hash(data, minimum=8)
    challenge_id = secrets.token_urlsafe(32)
    response = {"challengeId": challenge_id, "expiresIn": 300, "resendAfter": 60}
    code = f"{secrets.randbelow(1_000_000):06d}"
    with shop_registry.connect(write=True) as registry:
        registry.execute("DELETE FROM shop_signups WHERE expires_at <= ?", (now,))
        if registry.execute("SELECT 1 FROM accounts WHERE email = ?", (email,)).fetchone():
            # Return the same response without disclosing an existing account.
            return success(response, 202)
        registry.execute("DELETE FROM shop_signups WHERE email = ?", (email,))
        registry.execute("""
            INSERT INTO shop_signups
                (id, email, shop_name, full_name, password_hash, code_digest, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (challenge_id, email, shop_name, full_name, hashed, digest(challenge_id, code), now, now + 300))
    try:
        email_service.send_otp(email, code, "shop registration")
    except Exception:
        current_app.logger.warning("Shop registration email delivery failed")
        with shop_registry.connect(write=True) as registry:
            registry.execute("DELETE FROM shop_signups WHERE id = ?", (challenge_id,))
        return failure("OTP_DELIVERY_FAILED", "The verification email could not be sent. Try again shortly.", 503)
    with shop_registry.connect(write=True) as registry:
        registry.execute("UPDATE shop_signups SET delivered = 1 WHERE id = ?", (challenge_id,))
    return success(response, 202)


def check_code(challenge, challenge_id, code):
    if not challenge or not challenge["delivered"]:
        return failure("INVALID_OTP", "Request a new verification code.", 400)
    if challenge["expires_at"] <= int(time.time()):
        return failure("OTP_EXPIRED", "That code has expired. Request a new code.", 400)
    if challenge["attempts"] >= 5:
        return failure("OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.", 429)
    if not hmac.compare_digest(challenge["code_digest"], digest(challenge_id, code)):
        return failure("INVALID_OTP", "The verification code is incorrect.", 400)
    return None


def confirm_signup(data):
    if not shop_registry.signup_enabled():
        return unavailable()
    challenge_id = required_string(data, "challengeId", "Verification request", 64)
    code = required_string(data, "otp", "OTP", 6)
    if not re.fullmatch(r"[0-9]{6}", code):
        raise InvalidDataError("Enter the six-digit code sent to your email.")
    with shop_registry.connect() as registry:
        entry = registry.execute("SELECT email FROM shop_signups WHERE id = ?", (challenge_id,)).fetchone()
    allowed, retry = admit_attempt("shop-confirm", account=entry["email"] if entry else challenge_id)
    if not allowed:
        return limited(retry)
    with shop_registry.connect(write=True) as registry:
        challenge = registry.execute("SELECT * FROM shop_signups WHERE id = ?", (challenge_id,)).fetchone()
        error = check_code(challenge, challenge_id, code)
        if error:
            if challenge and challenge["delivered"] and challenge["attempts"] < 5 and challenge["expires_at"] > int(time.time()):
                registry.execute("UPDATE shop_signups SET attempts = attempts + 1 WHERE id = ?", (challenge_id,))
            return error
        if challenge["completed_shop"]:
            return success({"registered": True})
        if registry.execute("SELECT 1 FROM accounts WHERE email = ?", (challenge["email"],)).fetchone():
            raise ConflictError("An account already exists for this email.")

    path = Path(current_app.config["SHOP_DATABASE_DIR"]).resolve() / f"{secrets.token_hex(24)}.sqlite3"
    initialize(path, None)
    with closing(open_existing(path)) as initial:
        shop_id = store_identity(initial)
    select_shop(shop_id, str(path))
    # The file is unreachable by sign-in until its owner and directory entry commit together.
    try:
        error, created = publish_shop(path, shop_id, challenge_id, code)
    except ConflictError:
        close_db_connection()
        path.unlink()
        raise
    if not created:
        close_db_connection()
        path.unlink()
    return error or success({"registered": True}, 201 if created else 200)


def publish_shop(path, shop_id, challenge_id, code):
    with transaction(get_db_connection(), accounts=True) as connection:
        challenge = connection.execute("SELECT * FROM registry.shop_signups WHERE id = ?", (challenge_id,)).fetchone()
        error = check_code(challenge, challenge_id, code)
        if error or challenge["completed_shop"]:
            return error, False
        connection.execute("INSERT INTO registry.shops (id, database_path) VALUES (?, ?)", (shop_id, str(path)))
        insert_user(connection, challenge["full_name"], challenge["email"], challenge["password_hash"],
                    None, "owner", verified_at=int(time.time()))
        connection.execute("INSERT INTO store_settings (store_name, owner_name, updated_at) VALUES (?, ?, utc_now())",
                           (challenge["shop_name"], challenge["full_name"]))
        connection.execute("""
            UPDATE registry.shop_signups
            SET completed_shop = ?, password_hash = '', full_name = '', shop_name = '' WHERE id = ?
        """, (shop_id, challenge_id))
        return None, True
