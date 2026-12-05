"""Email verification before an administrator or staff account is created."""
import hashlib
import hmac
import json
import re
import secrets
import time

from flask import current_app

import email_service
from database.db import transaction
from functions import auth_functions
from functions.errors import InvalidDataError
from .common import failure, required_string, success

STAFF_EMAIL_SCOPE = "staff-email"
STAFF_PROOF_SECONDS = 30 * 60


def digest(challenge_id, code):
    return hmac.new(
        str(current_app.config["SECRET_KEY"]).encode(),
        f"account-verification:{challenge_id}:{code}".encode(),
        hashlib.sha256,
    ).hexdigest()


def setup_complete():
    return failure("SETUP_COMPLETE", "An administrator account already exists. Sign in to continue.", 409)


def request_code(scope, actor, details):
    now = int(time.time())
    challenge_id = secrets.token_urlsafe(32)
    code = f"{secrets.randbelow(1_000_000):06d}"
    email = details["email"]
    with transaction() as connection:
        if scope == "owner" and auth_functions.owner_exists(connection):
            return setup_complete()
        auth_functions.check_email(connection, email)
        connection.execute("DELETE FROM account_verifications WHERE expires_at <= ?", (now,))
        previous = connection.execute("""
            SELECT created_at FROM account_verifications
            WHERE scope = ? AND actor = ? AND email = ?
        """, (scope, actor, email)).fetchone()
        recent = connection.execute("""
            SELECT COUNT(*) FROM account_verifications
            WHERE scope = ? AND actor = ? AND created_at > ?
        """, (scope, actor, now - 60)).fetchone()[0]
        if (previous and previous["created_at"] > now - 60) or recent >= 5:
            return failure("OTP_COOLDOWN", "Wait a minute before requesting another code.", 429)
        connection.execute("""
            INSERT INTO account_verifications
                (id, scope, actor, email, details_json, code_digest, created_at, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(scope, actor, email) DO UPDATE SET id=excluded.id,
                details_json=excluded.details_json, code_digest=excluded.code_digest,
                created_at=excluded.created_at, expires_at=excluded.expires_at, attempts=0, delivered=0, verified_at=NULL
        """, (challenge_id, scope, actor, email, json.dumps(details), digest(challenge_id, code), now, now + 300))

    try:
        email_service.send_otp(email, code, "account verification")
    except Exception:
        current_app.logger.exception("Account verification email delivery failed")
        with transaction() as connection:
            # Keep the cooldown, but discard the submitted account details.
            connection.execute("UPDATE account_verifications SET details_json = '{}' WHERE id = ?", (challenge_id,))
        return failure("OTP_DELIVERY_FAILED", "The verification email could not be sent. Check mail setup and try again in a minute.", 503)

    with transaction() as connection:
        connection.execute("UPDATE account_verifications SET delivered = 1 WHERE id = ?", (challenge_id,))
    return success({"challengeId": challenge_id, "expiresIn": 300, "resendAfter": 60}, 202)


def confirm_code(scope, actor, data, *, expected_email=""):
    challenge_id = required_string(data, "challengeId", "Verification request", 64)
    code = required_string(data, "otp", "OTP", 6)
    if not re.fullmatch(r"[0-9]{6}", code):
        raise InvalidDataError("Enter the six-digit code sent to your email.")
    with transaction(accounts=scope != STAFF_EMAIL_SCOPE) as connection:
        if scope == "owner" and auth_functions.owner_exists(connection):
            return setup_complete()
        challenge = connection.execute("""
            SELECT * FROM account_verifications
            WHERE id = ? AND scope = ? AND actor = ? AND delivered = 1 AND verified_at IS NULL
        """, (challenge_id, scope, actor)).fetchone()
        if challenge is None or (expected_email and challenge["email"] != expected_email):
            return failure("INVALID_OTP", "Request a new verification code.", 400)
        now = int(time.time())
        if challenge["expires_at"] <= now:
            return failure("OTP_EXPIRED", "That code has expired. Request a new code.", 400)
        if challenge["attempts"] >= 5:
            return failure("OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.", 429)
        if not hmac.compare_digest(challenge["code_digest"], digest(challenge_id, code)):
            connection.execute("UPDATE account_verifications SET attempts = attempts + 1 WHERE id = ?", (challenge_id,))
            if challenge["attempts"] + 1 == 5:
                return failure("OTP_ATTEMPTS_EXCEEDED", "Too many attempts. Request a new code.", 429)
            return failure("INVALID_OTP", "The verification code is incorrect.", 400)

        if scope == STAFF_EMAIL_SCOPE:
            connection.execute("""
                UPDATE account_verifications SET verified_at = ?, expires_at = ?
                WHERE id = ?
            """, (now, now + STAFF_PROOF_SECONDS, challenge_id))
            return success({"challengeId": challenge_id, "email": challenge["email"]},
                           message="Email verified.")

        user = auth_functions.insert_user(
            connection, role=scope, creator=actor or None, verified_at=now,
            **json.loads(challenge["details_json"]),
        )
        if scope == "owner":
            connection.execute("DELETE FROM account_verifications WHERE scope = 'owner'")
        else:
            connection.execute("DELETE FROM account_verifications WHERE id = ?", (challenge_id,))
    return success(user, 201, "Administrator account created." if scope == "owner" else "Staff account created.")



def create_verified_staff(challenge_id, actor, details):
    with transaction(accounts=True) as connection:
        proof = connection.execute("""
            SELECT verified_at FROM account_verifications
            WHERE id = ? AND scope = ? AND actor = ? AND email = ?
                AND verified_at IS NOT NULL AND expires_at > ?
        """, (challenge_id, STAFF_EMAIL_SCOPE, actor, details["email"], int(time.time()))).fetchone()
        if proof is None:
            return failure("EMAIL_VERIFICATION_REQUIRED", "Verify this email address before creating the account.", 422)
        user = auth_functions.insert_user(
            connection, role="staff", creator=actor, verified_at=proof["verified_at"], **details,
        )
        connection.execute("DELETE FROM account_verifications WHERE id = ?", (challenge_id,))
    return success(user, 201, "Staff account created.")
