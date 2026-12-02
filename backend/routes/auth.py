"""Registration, login and current-user endpoints."""
from flask import Blueprint, g
from werkzeug.security import check_password_hash

from functions import auth_functions
from functions.errors import InvalidDataError
from .common import (
    api_endpoint, auth_required, failure, get_json_object, make_access_token,
    required_string, success,
)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@bp.post("/register")
@api_endpoint
def register():
    return failure("ACCOUNT_PROVISIONING_REQUIRED", "Ask the pharmacy administrator to create your account.", 403)


@bp.post("/login")
@api_endpoint
def login():
    data = get_json_object()
    email = required_string(data, "email", "Email", 254).lower()
    password = data.get("password")
    if not isinstance(password, str) or not password or len(password) > 256:
        raise InvalidDataError("Enter a password of up to 256 characters.")
    user = auth_functions.get_user_by_email(email)
    if not user or user.get("status", "active").lower() != "active":
        return failure("INVALID_CREDENTIALS", "Email or password is incorrect.", 401)
    stored_hash = user.get("password_hash")
    if not stored_hash or not check_password_hash(stored_hash, password):
        return failure("INVALID_CREDENTIALS", "Email or password is incorrect.", 401)
    auth_functions.set_last_login(int(user["id"]))
    return success({
        "user": auth_functions.public_user(user),
        "accessToken": make_access_token(user["id"], user["session_version"]),
        "tokenType": "Bearer",
    })


@bp.get("/me")
@api_endpoint
@auth_required
def me():
    return success(auth_functions.public_user(g.current_user))
