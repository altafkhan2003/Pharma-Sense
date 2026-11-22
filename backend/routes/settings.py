"""Store profile settings. Display preferences remain browser-local in the current UI."""
from flask import Blueprint, g
from functions import settings_functions
from .common import api_endpoint, auth_required, failure, get_json_object, optional_string, required_string, success

bp = Blueprint("settings", __name__, url_prefix="/api/settings")
ALLOWED_FIELDS = {
    "storeName", "ownerName", "licenseNumber", "gstin", "address", "phone", "email", "invoicePrefix", "logoPath"
}


@bp.get("")
@api_endpoint
@auth_required
def get_settings():
    return success(settings_functions.get_store_settings())


@bp.put("")
@api_endpoint
@auth_required
def update_settings():
    if g.current_user["role"] != "owner":
        return failure("FORBIDDEN", "Only the owner can edit the store profile.", 403)
    data = get_json_object()
    unknown = set(data) - ALLOWED_FIELDS
    if unknown:
        return failure("VALIDATION_ERROR", f"Unsupported settings fields: {', '.join(sorted(unknown))}.", 422)
    payload = {
        "storeName": required_string(data, "storeName", "Store name", 160) if "storeName" in data else None,
        "ownerName": optional_string(data, "ownerName", 120),
        "licenseNumber": optional_string(data, "licenseNumber", 40),
        "gstin": optional_string(data, "gstin", 20),
        "address": optional_string(data, "address", 500),
        "phone": optional_string(data, "phone", 30),
        "email": optional_string(data, "email", 254),
        "invoicePrefix": optional_string(data, "invoicePrefix", 10),
        "logoPath": optional_string(data, "logoPath", 500),
    }
    return success(settings_functions.update_store_settings({key: payload[key] for key in data}), message="Store settings updated.")
