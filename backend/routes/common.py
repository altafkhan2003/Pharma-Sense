"""Shared request validation, JSON responses and authentication helpers."""
from functools import wraps
from datetime import date
from flask import current_app, g, jsonify, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import generate_password_hash

from functions import auth_functions
from functions.errors import (
    ConflictError,
    DataLayerNotImplemented,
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


def positive_int(value, label, allow_zero=False):
    if isinstance(value, bool):
        raise InvalidDataError(f"{label} must be a whole number.")
    try:
        converted = int(value)
    except (TypeError, ValueError):
        raise InvalidDataError(f"{label} must be a whole number.")
    minimum = 0 if allow_zero else 1
    if isinstance(value, float) and not value.is_integer():
        raise InvalidDataError(f"{label} must be a whole number.")
    if converted < minimum:
        raise InvalidDataError(f"{label} must be {('zero or more' if allow_zero else 'at least 1')}.")
    return converted


def positive_number(value, label, allow_zero=False):
    if isinstance(value, bool):
        raise InvalidDataError(f"{label} must be a number.")
    try:
        converted = float(value)
    except (TypeError, ValueError):
        raise InvalidDataError(f"{label} must be a number.")
    if converted != converted or converted in (float("inf"), float("-inf")):
        raise InvalidDataError(f"{label} must be a finite number.")
    if converted < (0 if allow_zero else 0.0000001):
        raise InvalidDataError(f"{label} must be {('zero or more' if allow_zero else 'greater than zero')}.")
    return converted



def optional_bool(data, key, default=False):
    value = data.get(key, default)
    if not isinstance(value, bool):
        raise InvalidDataError(f"{key} must be true or false.")
    return value


def iso_date(value, label):
    if not isinstance(value, str):
        raise InvalidDataError(f"{label} must use YYYY-MM-DD format.")
    try:
        parsed = date.fromisoformat(value)
        if parsed.isoformat() != value:
            raise ValueError
    except ValueError:
        raise InvalidDataError(f"{label} must use YYYY-MM-DD format.")
    return value


def pagination_args():
    try:
        page = int(request.args.get("page", "1"))
        page_size = int(request.args.get("pageSize", request.args.get("limit", "50")))
    except ValueError:
        raise InvalidDataError("page and pageSize must be whole numbers.")
    if page < 1:
        raise InvalidDataError("page must be at least 1.")
    if not 1 <= page_size <= 200:
        raise InvalidDataError("pageSize must be between 1 and 200.")
    return page, page_size


def make_access_token(user_id):
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="pharmasense-access-v1")
    return serializer.dumps({"user_id": int(user_id), "purpose": "access"})


def read_access_token(token):
    serializer = URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="pharmasense-access-v1")
    return serializer.loads(token, max_age=current_app.config["AUTH_TOKEN_MAX_AGE_SECONDS"])


def auth_required(view):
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
        if payload.get("purpose") != "access" or not isinstance(payload.get("user_id"), int):
            return failure("INVALID_TOKEN", "The access token is invalid.", 401)
        user = auth_functions.get_user_by_id(payload["user_id"])
        if not user:
            return failure("USER_UNAVAILABLE", "This account is unavailable. Please log in again.", 401)
        g.current_user = user
        return view(*args, **kwargs)
    return wrapped


def current_user_id():
    return int(g.current_user["id"])


def handle_data_error(error):
    if isinstance(error, DataLayerNotImplemented):
        return failure("DATA_LAYER_PENDING", str(error), 501)
    if isinstance(error, RecordNotFound):
        return failure("NOT_FOUND", str(error) or "Record not found.", 404)
    if isinstance(error, ConflictError):
        return failure("CONFLICT", str(error), 409)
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
            return fn(*args, **kwargs)
        except Exception as error:
            from flask import current_app
            if isinstance(error, (DataLayerNotImplemented, RecordNotFound, ConflictError,
                                  InsufficientStockError, InvalidDataError)):
                return handle_data_error(error)
            if isinstance(error, ValueError):
                return failure("VALIDATION_ERROR", str(error), 422)
            current_app.logger.exception("Unhandled API error")
            return handle_data_error(error)
    return wrapped
