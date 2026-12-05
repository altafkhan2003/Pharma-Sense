"""Shared request validation, JSON responses and authentication helpers."""
from functools import partial, wraps
import re
import sqlite3
from datetime import date
from decimal import Decimal, InvalidOperation
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.exceptions import RequestEntityTooLarge
from werkzeug.security import generate_password_hash
from functions.permissions import effective_permissions
from database.db import DatabaseUnavailable, get_db_connection, select_shop, store_identity
from database import shop_registry

from functions import auth_functions
from functions.errors import (
    PermissionDenied,
    ConflictError,
    InsufficientStockError,
    InvalidDataError,
    RecordNotFound,
)


def success(data=None, status=200, message=None):
    payload = {"success": True, "data": data}
    if message:
        payload["message"] = message
    return jsonify(payload), status


def failure(code, message, status):
    return jsonify({"success": False, "error": {"code": code, "message": message}}), status


def get_json_object():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise InvalidDataError("Request body must be a JSON object.")
    return data


def required_string(data, key, label=None, max_length=255):
    value = data.get(key)
    label = label or key
    if not isinstance(value, str) or not value.strip():
        raise InvalidDataError(f"{label} is required.")
    value = value.strip()
    if len(value) > max_length:
        raise InvalidDataError(f"{label} must be {max_length} characters or fewer.")
    return value


def optional_string(data, key, max_length=1000):
    value = data.get(key)
    if value is None:
        return None
    if not isinstance(value, str):
        raise InvalidDataError(f"{key} must be text.")
    value = value.strip()
    if len(value) > max_length:
        raise InvalidDataError(f"{key} must be {max_length} characters or fewer.")
    return value or None


def account_email(data):
    email = required_string(data, "email", "Email", 254).lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise InvalidDataError("Enter a valid email address.")
    return email


def password_hash(data, minimum=6):
    password = data.get("password")
    if not isinstance(password, str) or not password.strip() or not minimum <= len(password) <= 256:
        raise InvalidDataError(f"Use a password of {minimum}–256 characters.")
    return generate_password_hash(password)


def whole_number(value, label, minimum, maximum):
    if isinstance(value, bool) or (isinstance(value, str) and not re.fullmatch(r"[+-]?[0-9]+", value.strip())):
        raise InvalidDataError(f"{label} must be a whole number.")
    try:
        converted = int(value)
    except (TypeError, ValueError, OverflowError):
        raise InvalidDataError(f"{label} must be a whole number.")
    if isinstance(value, float) and not value.is_integer():
        raise InvalidDataError(f"{label} must be a whole number.")
    if not minimum <= converted <= maximum:
        raise InvalidDataError(f"{label} must be between {minimum} and {maximum}.")
    return converted


def positive_int(value, label, allow_zero=False, maximum=2_147_483_647):
    return whole_number(value, label, 0 if allow_zero else 1, maximum)


def positive_number(value, label, allow_zero=False, maximum=9_999_999_999.99):
    if isinstance(value, bool):
        raise InvalidDataError(f"{label} must be a number.")
    try:
        converted = float(value)
    except (TypeError, ValueError, OverflowError):
        raise InvalidDataError(f"{label} must be a number.")
    if converted != converted or converted in (float("inf"), float("-inf")):
        raise InvalidDataError(f"{label} must be a finite number.")
    if converted < (0 if allow_zero else 0.0000001):
        raise InvalidDataError(f"{label} must be {('zero or more' if allow_zero else 'greater than zero')}.")
    if converted > maximum:
        raise InvalidDataError(f"{label} must be {maximum} or less.")
    return converted


def money_amount(value, label):
    try:
        raw = Decimal(str(value))
        if raw.is_finite() and 0 <= raw <= Decimal("9999999999.99") and raw == raw.quantize(Decimal("0.01")):
            return raw.quantize(Decimal("0.01"))
    except InvalidOperation:
        pass
    raise InvalidDataError(f"{label} must be a nonnegative amount with at most two decimal places.")


def optional_bool(data, key, default=False):
    value = data.get(key, default)
    if not isinstance(value, bool):
        raise InvalidDataError(f"{key} must be true or false.")
    return value


def iso_date(value, label):
    if not isinstance(value, str):
        raise InvalidDataError(f"{label} must be a valid YYYY-MM-DD date from 1900 through 9998.")
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value or not 1900 <= parsed.year <= 9998:
            raise ValueError
    except ValueError:
        raise InvalidDataError(f"{label} must be a valid YYYY-MM-DD date from 1900 through 9998.")
    return value


def pagination_args():
    page = positive_int(request.args.get("page", "1"), "page", maximum=1_000_001)
    page_size = positive_int(request.args.get("pageSize", request.args.get("limit", "50")), "pageSize", maximum=200)
    if (page - 1) * page_size > 1_000_000:
        raise InvalidDataError("The requested page offset exceeds 1,000,000 records.")
    return page, page_size


def query_text(key="q", maximum=200):
    return optional_string(request.args, key, maximum) or ""


def query_choice(key, options, default=None):
    value = request.args.get(key, default)
    if value is not None and value not in options:
        raise InvalidDataError(f"{key} must be one of: {', '.join(options)}.")
    return value


def query_id(key):
    value = request.args.get(key)
    return positive_int(value, key) if value is not None else None


def query_bool(key, default=None):
    value = query_choice(key, ("true", "false"))
    return default if value is None else value == "true"


def query_dates():
    return {key: iso_date(request.args[key], key) for key in ("from", "to") if key in request.args}


def operation_key():
    key = request.headers.get("Idempotency-Key", "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{8,128}", key):
        raise InvalidDataError("Supply an Idempotency-Key of 8–128 letters, digits, hyphens or underscores.")
    return key


def make_access_token(user_id, session_version, session_id):
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="pharmasense-access-v1")
    payload = {"user_id": int(user_id), "purpose": "access", "version": session_version, "sid": session_id}
    if shop_registry.enabled():
        payload["shop_id"] = store_identity(get_db_connection())
    return serializer.dumps(payload)


def read_access_token(token):
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="pharmasense-access-v1")
    return serializer.loads(token, max_age=current_app.config["AUTH_TOKEN_MAX_AGE_SECONDS"])


def auth_required(view=None, *, touch=True):
    if view is None:
        return partial(auth_required, touch=touch)

    @wraps(view)
    def wrapped(*args, **kwargs):
        header = request.headers.get("Authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token.strip():
            return failure("AUTH_REQUIRED", "A valid Bearer access token is required.", 401)
        try:
            payload = read_access_token(token.strip())
        except SignatureExpired:
            return failure("TOKEN_EXPIRED", "Your session has expired. Please log in again.", 401)
        except BadSignature:
            return failure("INVALID_TOKEN", "The access token is invalid.", 401)
        if not isinstance(payload, dict) or payload.get("purpose") != "access" or not isinstance(payload.get("user_id"), int):
            return failure("INVALID_TOKEN", "The access token is invalid.", 401)
        if not isinstance(payload.get("sid"), str) or not isinstance(payload.get("version"), int):
            return failure("SESSION_REVOKED", "Please sign in again to continue.", 401)
        if shop_registry.enabled():
            shop_id = payload.get("shop_id")
            shop = shop_registry.find_shop(shop_id) if isinstance(shop_id, str) else None
            if not shop:
                return failure("SESSION_REVOKED", "Please sign in again to continue.", 401)
            select_shop(shop["id"], shop["database_path"])
        elif "shop_id" in payload:
            return failure("SESSION_REVOKED", "Please sign in again to continue.", 401)
        user = auth_functions.session_user(payload["sid"], payload["user_id"], payload["version"], touch=touch)
        if not user:
            return failure("SESSION_REVOKED", "Your session has ended. Please sign in again.", 401)
        g.session_id = payload["sid"]
        g.current_user = user
        g.permissions = effective_permissions(user)
        return view(*args, **kwargs)
    return wrapped


def require_permissions(*permissions):
    def decorate(view):
        @auth_required
        @wraps(view)
        def wrapped(*args, **kwargs):
            if not all(permission in g.permissions for permission in permissions):
                return failure("FORBIDDEN", "Your account does not have permission for this action.", 403)
            return view(*args, **kwargs)
        return wrapped
    return decorate


def owner_required(view):
    @auth_required
    @wraps(view)
    def wrapped(*args, **kwargs):
        if g.current_user["role"] != "owner":
            return failure("FORBIDDEN", "Only an owner can perform this action.", 403)
        return view(*args, **kwargs)
    return wrapped


def current_user_id():
    return int(g.current_user["id"])


def handle_data_error(error):
    if isinstance(error, PermissionDenied):
        return failure("FORBIDDEN", str(error), 403)
    if isinstance(error, RecordNotFound):
        return failure("NOT_FOUND", str(error) or "Record not found.", 404)
    if isinstance(error, ConflictError):
        return failure(getattr(error, "code", "CONFLICT"), str(error), 409)
    if isinstance(error, InsufficientStockError):
        return failure("INSUFFICIENT_STOCK", str(error), 409)
    if isinstance(error, InvalidDataError):
        return failure("VALIDATION_ERROR", str(error), 422)
    return failure("INTERNAL_ERROR", "An unexpected server error occurred.", 500)


def api_endpoint(fn):
    """Convert known service exceptions into the common JSON error envelope."""
    @wraps(fn)
    def wrapped(*args, **kwargs):
        try:
            for key, value in kwargs.items():
                if isinstance(value, int):
                    positive_int(value, key)
            return fn(*args, **kwargs)
        except RequestEntityTooLarge:
            return failure("REQUEST_TOO_LARGE", "The request exceeds the supported size.", 413)
        except Exception as error:
            if isinstance(error, (RecordNotFound, ConflictError,
                                  InsufficientStockError, InvalidDataError, PermissionDenied)):
                return handle_data_error(error)
            if isinstance(error, DatabaseUnavailable):
                return failure("DATABASE_UNAVAILABLE", str(error), 503)
            if isinstance(error, shop_registry.RegistryUnavailable):
                return failure("DATABASE_UNAVAILABLE", "The shop directory is unavailable. Try again shortly.", 503)
            if isinstance(error, sqlite3.OperationalError) and (getattr(error, "sqlite_errorcode", 0) & 255) in (
                sqlite3.SQLITE_CANTOPEN, sqlite3.SQLITE_BUSY, sqlite3.SQLITE_LOCKED, sqlite3.SQLITE_READONLY
            ):
                return failure("DATABASE_UNAVAILABLE", "The store database is unavailable. Try again shortly.", 503)
            if isinstance(error, ValueError):
                return failure("VALIDATION_ERROR", str(error), 422)
            current_app.logger.exception("Unhandled API error")
            return handle_data_error(error)
    return wrapped
