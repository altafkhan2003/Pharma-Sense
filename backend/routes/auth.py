"""Registration, login and current-user endpoints."""
import re
from flask import Blueprint, g
from werkzeug.security import check_password_hash, generate_password_hash

from functions import auth_functions
from .common import (
    api_endpoint, failure, get_json_object, make_access_token, optional_string,
    required_string, success,
)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


@bp.post("/register")
@api_endpoint
def register():
    data = get_json_object()
    full_name = required_string(data, "fullName", "Full name", 120)
    email = required_string(data, "email", "Email", 254).lower()
    password = required_string(data, "password", "Password", 256)
    phone = optional_string(data, "phone", 30)
    if not EMAIL_RE.match(email):
        return failure("VALIDATION_ERROR", "Enter a valid email address.", 422)
    if len(password) < 6:
        return failure("VALIDATION_ERROR", "Password must contain at least 6 characters.", 422)
    # Public registration always creates an owner. Never accept role from the client.
    user = auth_functions.create_user(
        full_name=full_name,
        email=email,
        password_hash=generate_password_hash(password),
        phone=phone,
        role="owner",
    )
    return success(user, 201, "Account created. You can now log in.")


@bp.post("/login")
@api_endpoint
def login():
    data = get_json_object()
    email = required_string(data, "email", "Email", 254).lower()
    password = required_string(data, "password", "Password", 256)
    user = auth_functions.get_user_by_email(email)
    if not user or user.get("status", "active").lower() != "active":
        return failure("INVALID_CREDENTIALS", "Email or password is incorrect.", 401)
    stored_hash = user.get("password_hash")
    if not stored_hash or not check_password_hash(stored_hash, password):
        return failure("INVALID_CREDENTIALS", "Email or password is incorrect.", 401)
    auth_functions.set_last_login(int(user["id"]))
    public_user = {
        "id": user["id"],
        "fullName": user["full_name"],
        "email": user["email"],
        "phone": user.get("phone"),
        "role": user.get("role", "owner"),
    }
    return success({"user": public_user, "accessToken": make_access_token(user["id"]), "tokenType": "Bearer"})


@bp.get("/me")
@api_endpoint
def me():
    from .common import auth_required
    @auth_required
    def current_user():
        user = g.current_user
        return success({
            "id": user["id"],
            "fullName": user.get("fullName") or user.get("full_name"),
            "email": user["email"],
            "phone": user.get("phone"),
            "role": user.get("role"),
        })
    return current_user()
