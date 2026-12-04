"""Store profile settings. Display preferences remain browser-local in the current UI."""
import re

from flask import Blueprint
from functions.errors import InvalidDataError
from functions import admin_audit, settings_functions
from .common import api_endpoint, auth_required, current_user_id, failure, get_json_object, optional_string, owner_required, pagination_args, positive_int, required_string, success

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
@owner_required
def update_settings():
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
    return success(settings_functions.update_store_settings({key: payload[key] for key in data}, current_user_id()), message="Store settings updated.")


@bp.get("/admin-audit")
@api_endpoint
@owner_required
def list_admin_audit():
    response, status = success(admin_audit.list_events(*pagination_args()))
    response.headers["Cache-Control"] = "private, no-store"
    return response, status


@bp.get("/invoice-profile")
@api_endpoint
@owner_required
def get_invoice_profile():
    return success(settings_functions.invoice_profile())


@bp.post("/invoice-profile")
@api_endpoint
@owner_required
def approve_invoice_profile():
    data = get_json_object()
    document_type = data.get("documentType")
    if document_type not in ("receipt", "gst_local"):
        raise InvalidDataError("Choose a sales receipt or a local GST invoice.")
    gstin = optional_string(data, "gstin", 15)
    gstin = gstin.upper() if gstin else None
    if gstin and not re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", gstin):
        raise InvalidDataError("Enter a GSTIN in its 15-character format.")
    state_name = optional_string(data, "stateName", 80)
    tax_label = data.get("localTaxLabel")
    if document_type == "gst_local" and (not gstin or not state_name or tax_label not in ("SGST", "UTGST")):
        raise InvalidDataError("Local GST invoices require seller GSTIN, state or territory, and the local GST component.")
    previous = data.get("previousProfileId")
    if "previousProfileId" not in data:
        raise InvalidDataError("Provide the previous profile ID, or null for the first approval.")
    payload = {
        "documentType": document_type,
        "sellerName": required_string(data, "sellerName", "Verified seller name", 160),
        "address": required_string(data, "address", "Verified seller address", 500),
        "gstin": gstin, "stateName": state_name, "localTaxLabel": tax_label if document_type == "gst_local" else None,
        "licenseNumber": optional_string(data, "licenseNumber", 40),
        "phone": optional_string(data, "phone", 30),
        "sourceReference": required_string(data, "sourceReference", "Profile source reference", 500),
        "previousProfileId": positive_int(previous, "Previous profile ID") if previous is not None else None,
    }
    return success(settings_functions.approve_invoice_profile(payload, current_user_id()), 201)
