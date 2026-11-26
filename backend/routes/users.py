"""Owner-only store account administration."""
import json
import re
from flask import Blueprint
from werkzeug.security import generate_password_hash

from functions import auth_functions
from functions.errors import InvalidDataError
from functions.permissions import PERMISSIONS
from .common import (
    api_endpoint, current_user_id, get_json_object, optional_string, owner_required,
    pagination_args, query_text, required_string, success,
)

bp = Blueprint("users", __name__, url_prefix="/api/users")


def account_email(data):
    email = required_string(data, "email", "Email", 254).lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise InvalidDataError("Enter a valid email address.")
    return email


def password_hash(data):
    password = data.get("password")
    if not isinstance(password, str) or not password.strip() or not 12 <= len(password) <= 256:
        raise InvalidDataError("Use a password of 12–256 characters.")
    return generate_password_hash(password)


def permissions(data):
    value = data.get("permissions")
    if not isinstance(value, list) or any(not isinstance(key, str) or key not in PERMISSIONS for key in value):
        raise InvalidDataError("Choose valid account permissions.")
    return [key for key in PERMISSIONS if key in value]


@bp.get("")
@api_endpoint
@owner_required
def list_users():
    result = auth_functions.list_users(query_text(), *pagination_args())
    return success({**result, "permissionOptions": PERMISSIONS, "defaultPermissions": list(PERMISSIONS)})


@bp.post("")
@api_endpoint
@owner_required
def create_user():
    data = get_json_object()
    if data.get("role", "staff") != "staff":
        raise InvalidDataError("Create staff accounts here. Use the CLI to provision an owner.")
    result = auth_functions.create_user(
        required_string(data, "fullName", "Name", 120), account_email(data), password_hash(data),
        optional_string(data, "phone", 30), "staff",
        permissions(data) if "permissions" in data else list(PERMISSIONS), current_user_id(),
    )
    return success(result, 201, "Staff account created.")


@bp.patch("/<int:user_id>")
@api_endpoint
@owner_required
def update_user(user_id):
    data = get_json_object()
    if not data or set(data) - {"fullName", "email", "phone", "status", "permissions"}:
        raise InvalidDataError("Provide account details, status or staff permissions to update.")
    changes = {}
    if "fullName" in data:
        changes["full_name"] = required_string(data, "fullName", "Name", 120)
    if "email" in data:
        changes["email"] = account_email(data)
    if "phone" in data:
        changes["phone"] = optional_string(data, "phone", 30)
    if "permissions" in data:
        changes["permissions_json"] = json.dumps(permissions(data))
    if "status" in data:
        if data["status"] not in ("active", "inactive"):
            raise InvalidDataError("Status must be active or inactive.")
        changes["status"] = data["status"]
    return success(auth_functions.update_user(user_id, changes), message="Account updated.")


@bp.post("/<int:user_id>/password")
@api_endpoint
@owner_required
def reset_password(user_id):
    result = auth_functions.update_user(user_id, {"password_hash": password_hash(get_json_object())})
    return success(result, message="Password reset and existing sessions revoked.")


@bp.delete("/<int:user_id>")
@api_endpoint
@owner_required
def remove_user(user_id):
    return success(auth_functions.update_user(user_id, {"status": "inactive"}), message="Account deactivated.")
