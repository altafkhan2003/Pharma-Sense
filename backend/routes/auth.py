"""Registration, login, password recovery and current-user endpoints."""
import time
import hashlib
import hmac
from ipaddress import ip_address
import re
import secrets

from flask import Blueprint, current_app, g, request
from werkzeug.sansio.utils import host_is_trusted
from werkzeug.security import check_password_hash, generate_password_hash

from functions import auth_functions
from database import shop_registry
from database.db import select_shop
from functions.auth_limits import admit_attempt
from functions.errors import InvalidDataError
import email_service
from .verification import confirm_code, request_code, setup_complete
from .shop_signup import confirm_signup, request_signup
from .common import (
    account_email, api_endpoint, auth_required, failure, get_json_object, make_access_token,
    password_hash, required_string, success,
)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")
DUMMY_PASSWORD_HASH = generate_password_hash(secrets.token_hex(32))
RECOVERY_MESSAGE = "If this email belongs to an active PharmaSense account, check its inbox for a password reset code."


def throttled(message, retry_after):
    response, status = failure("AUTH_RATE_LIMITED", message, 429)
    response.headers["Retry-After"] = str(retry_after)
    return response, status


def local_setup_request():
    try:
        local_client = ip_address(request.remote_addr or "").is_loopback
    except ValueError:
        return False
    origin = request.headers.get("Origin")
    return (
        local_client
        and not any(request.headers.get(header) for header in ("Forwarded", "X-Forwarded-For", "X-Real-IP"))
        and host_is_trusted(request.host, ("localhost", "127.0.0.1", "[::1]"))
        and (origin is None or origin == request.host_url.rstrip("/")
             or origin in current_app.config["CORS_ORIGINS"])
    )


def setup_allowed():
    return bool(current_app.config["HOSTED_OWNER_SETUP_EMAIL"] or
                current_app.config["HOSTED_OWNER_SETUP_CODE_HASH"]) or local_setup_request()


def setup_code_accepted(data):
    expected = current_app.config["HOSTED_OWNER_SETUP_CODE_HASH"]
    if not expected:
        return True
    code = data.get("setupCode")
    if not isinstance(code, str) or len(code) > 128:
        return False
    digest = hashlib.sha256(code.strip().encode()).hexdigest()
    return hmac.compare_digest(digest, expected)


@bp.get("/setup")
@api_endpoint
def setup_status():
    if shop_registry.enabled():
        response, status = success({
            "setupRequired": False, "setupAvailable": False,
            "registrationAvailable": shop_registry.signup_enabled(),
        })
        response.cache_control.no_store = True
        return response, status
    response, status = success({
        "setupRequired": not auth_functions.owner_exists(),
        "setupAvailable": setup_allowed(),
        "setupCodeRequired": bool(current_app.config["HOSTED_OWNER_SETUP_CODE_HASH"]),
    })
    response.cache_control.no_store = True
    return response, status


@bp.post("/setup")
@api_endpoint
def setup_owner():
    if shop_registry.enabled():
        return setup_complete()
    if not setup_allowed():
        return failure("LOCAL_SETUP_REQUIRED", "Open PharmaSense on the computer running it to create the administrator.", 403)
    if auth_functions.owner_exists():
        return setup_complete()

    data = get_json_object()
    if not setup_code_accepted(data):
        return failure("OWNER_SETUP_CODE_REQUIRED", "Enter the store’s setup code.", 403)
    email = account_email(data)
    allowed_email = current_app.config["HOSTED_OWNER_SETUP_EMAIL"]
    if allowed_email and email != allowed_email:
        return failure("OWNER_SETUP_EMAIL_REQUIRED", "Use the email address configured for administrator setup.", 403)
    return request_code("owner", 0, {
        "full_name": required_string(data, "fullName", "Name", 120),
        "email": email, "password_hash": password_hash(data, minimum=8), "phone": None,
    })


@bp.post("/setup/confirm")
@api_endpoint
def confirm_owner():
    if shop_registry.enabled():
        return setup_complete()
    if not setup_allowed():
        return failure("LOCAL_SETUP_REQUIRED", "Open PharmaSense on the computer running it to create the administrator.", 403)
    data = get_json_object()
    if not setup_code_accepted(data):
        return failure("OWNER_SETUP_CODE_REQUIRED", "Enter the store’s setup code.", 403)
    return confirm_code("owner", 0, data, expected_email=current_app.config["HOSTED_OWNER_SETUP_EMAIL"])


def _otp_digest(email, otp):
    """Create a keyed digest so the six-digit OTP is never stored in plain text."""
    secret = str(current_app.config["SECRET_KEY"]).encode("utf-8")
    message = f"password-reset:{email.lower()}:{otp}".encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()


@bp.post("/register")
@api_endpoint
def register():
    if shop_registry.enabled():
        return request_signup(get_json_object())
    return failure("ACCOUNT_PROVISIONING_REQUIRED", "Ask the pharmacy administrator to create your account.", 403)


@bp.post("/register/confirm")
@api_endpoint
def register_confirm():
    return confirm_signup(get_json_object())


def find_login_user(email):
    if not shop_registry.enabled():
        return auth_functions.get_user_by_email(email)
    account = shop_registry.find_account(email)
    if not account:
        return None
    shop = shop_registry.find_shop(account["shop_id"])
    if not shop:
        raise shop_registry.RegistryUnavailable("The account's shop is missing.")
    select_shop(shop["id"], shop["database_path"])
    user = auth_functions.get_user_by_email(email)
    return user if user and user["id"] == account["user_id"] else None


@bp.post("/login")
@api_endpoint
def login():
    data = get_json_object()
    email = required_string(data, "email", "Email", 254).lower()
    password = data.get("password")
    if not isinstance(password, str) or not password or len(password) > 256:
        raise InvalidDataError("Enter a password of up to 256 characters.")
    allowed, retry = admit_attempt("login", account=email)
    if not allowed:
        return throttled("Too many sign-in attempts. Wait and try again.", retry)
    user = find_login_user(email)
    active = user and user["status"].lower() == "active"
    valid = check_password_hash(user["password_hash"] if active else DUMMY_PASSWORD_HASH, password)
    session_id = auth_functions.start_session(user) if active and valid else None
    if not session_id:
        return failure("INVALID_CREDENTIALS", "Email or password is incorrect.", 401)
    response, status = success({
        "user": auth_functions.session_profile(user),
        "accessToken": make_access_token(user["id"], user["session_version"], session_id),
        "tokenType": "Bearer",
    })
    response.cache_control.no_store = True
    return response, status


@bp.post("/password-reset/request")
@api_endpoint
def request_password_reset():
    data = get_json_object()
    email = account_email(data)

    now = int(time.time())
    allowed, _ = admit_attempt("recovery-send", "recovery-resend", account=email, now=now)
    if not allowed:
        return success({"message": RECOVERY_MESSAGE})
    # Known and unknown addresses use the same response and budgets.
    user = find_login_user(email)
    if user and user.get("status", "active").lower() == "active":
        otp = f"{secrets.randbelow(1_000_000):06d}"
        otp_hash = _otp_digest(email, otp)
        saved = auth_functions.store_password_reset_otp(
            email, otp_hash, now, now + 300, cooldown_seconds=60,
        )
        if saved:
            try:
                email_service.send_password_reset_otp(email, otp)
            except Exception:
                auth_functions.delete_password_reset_otp(email, otp_hash)
                current_app.logger.warning("Password recovery email delivery failed")

    return success({"message": RECOVERY_MESSAGE})


@bp.post("/password-reset/confirm")
@api_endpoint
def confirm_password_reset():
    data = get_json_object()
    email = required_string(data, "email", "Email", 254).lower()
    otp = required_string(data, "otp", "OTP", 6)
    new_password = required_string(data, "newPassword", "New password", 256)
    if not re.fullmatch(r"\d{6}", otp):
        raise InvalidDataError("Enter the 6-digit code sent to your email.")
    if len(new_password) < 8:
        raise InvalidDataError("New password must contain at least 8 characters.")

    now = int(time.time())
    allowed, retry = admit_attempt("recovery-confirm", account=email, now=now)
    if not allowed:
        return throttled("Too many recovery attempts. Wait and try again.", retry)
    if shop_registry.enabled() and not find_login_user(email):
        return failure("INVALID_OTP", "The code is incorrect or no longer valid. Request a new code if needed.", 400)
    result = auth_functions.complete_password_reset(email, _otp_digest(email, otp), new_password, now)
    if result == "success":
        return success({"message": "Password updated. You can now sign in with your new password."})
    return failure("INVALID_OTP", "The code is incorrect or no longer valid. Request a new code if needed.", 400)


@bp.get("/me")
@api_endpoint
@auth_required(touch=False)
def me():
    response, status = success(auth_functions.session_profile(g.current_user))
    response.cache_control.no_store = True
    return response, status


@bp.post("/logout")
@api_endpoint
@auth_required(touch=False)
def logout():
    auth_functions.end_session(g.session_id)
    return success({"sessionEnded": True})
