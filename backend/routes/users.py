"""Owner-only store account administration."""
import json
from flask import Blueprint

from functions import auth_functions
from .verification import STAFF_EMAIL_SCOPE, confirm_code, create_verified_staff, request_code
from functions.errors import InvalidDataError
from functions.permissions import ALL_PERMISSIONS, PERMISSIONS
from functions.pilot import payment_policy
from .common import (
    account_email, api_endpoint, current_user_id, get_json_object, optional_string,
    owner_required, pagination_args, password_hash, query_text, required_string, success,
)

bp = Blueprint("users", __name__, url_prefix="/api/users")


def permissions(data):
    if "permissions" not in data:
        raise InvalidDataError("Provide an explicit permission list. Use an empty list for no grants.")
    value = data["permissions"]
    if not isinstance(value, list) or any(not isinstance(key, str) or key not in ALL_PERMISSIONS for key in value):
        raise InvalidDataError("Choose valid account permissions.")
    return [key for key in ALL_PERMISSIONS if key in value]


@bp.get("")
@api_endpoint
@owner_required
def list_users():
    result = auth_functions.list_users(query_text(), *pagination_args())
    return success({**result, "permissionOptions": ALL_PERMISSIONS if payment_policy() != "legacy" else PERMISSIONS, "defaultPermissions": []})


@bp.post("")
@api_endpoint
@owner_required
def create_user():
    data = get_json_object()
    if data.get("role", "staff") != "staff":
        raise InvalidDataError("Only staff accounts can be added here.")
    grants = permissions(data)
    details = {
        "full_name": required_string(data, "fullName", "Name", 120),
        "email": account_email(data), "password_hash": password_hash(data),
        "phone": required_string(data, "phone", "Phone", 30),
        "permissions": grants,
    }
    if "verifiedChallengeId" in data:
        challenge = required_string(data, "verifiedChallengeId", "Email verification", 64)
        return create_verified_staff(challenge, current_user_id(), details)
    return request_code("staff", current_user_id(), details)


@bp.post("/email-verification")
@api_endpoint
@owner_required
def request_staff_email_verification():
    return request_code(STAFF_EMAIL_SCOPE, current_user_id(), {"email": account_email(get_json_object())})


@bp.post("/email-verification/confirm")
@api_endpoint
@owner_required
def confirm_staff_email_verification():
    return confirm_code(STAFF_EMAIL_SCOPE, current_user_id(), get_json_object())


@bp.post("/confirm")
@api_endpoint
@owner_required
def confirm_staff():
    return confirm_code("staff", current_user_id(), get_json_object())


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
    return success(auth_functions.update_user(user_id, changes, current_user_id()), message="Account updated.")


@bp.post("/<int:user_id>/password")
@api_endpoint
@owner_required
def reset_password(user_id):
    result = auth_functions.update_user(user_id, {"password_hash": password_hash(get_json_object())}, current_user_id())
    return success(result, message="Password reset and existing sessions revoked.")


@bp.delete("/<int:user_id>")
@api_endpoint
@owner_required
def remove_user(user_id):
    return success(auth_functions.update_user(user_id, {"status": "inactive"}, current_user_id()), message="Account deactivated.")
