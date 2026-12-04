"""Supplier CRUD endpoints."""
from flask import Blueprint, g
from functions import supplier_functions
from .common import api_endpoint, current_user_id, require_permissions, get_json_object, optional_bool, optional_string, pagination_args, query_bool, query_choice, query_text, required_string, success

bp = Blueprint("suppliers", __name__, url_prefix="/api/suppliers")


def _supplier_payload(data):
    payload = {
        "name": required_string(data, "name", "Supplier name", 160),
        "contactPerson": optional_string(data, "contactPerson", 120),
        "phone": optional_string(data, "phone", 30),
        "email": optional_string(data, "email", 254),
        "address": optional_string(data, "address", 500),
        "paymentTerms": optional_string(data, "paymentTerms", 80),
        "categories": optional_string(data, "categories", 250),
        "gstin": optional_string(data, "gstin", 20),
        "status": data.get("status", "active"),
        "followUpRequired": optional_bool(data, "followUpRequired", False),
    }
    if payload["status"] not in ("active", "inactive", "Active", "Inactive"):
        raise ValueError("status must be active or inactive.")
    payload["status"] = payload["status"].lower()
    return payload


@bp.get("")
@api_endpoint
@require_permissions("suppliers.manage")
def list_suppliers():
    page, page_size = pagination_args()
    can_view_orders = "orders.view" in g.permissions
    filters = {"q": query_text(), "status": query_choice("status", ("all", "active", "inactive"), "all"),
               "hasPendingOrder": query_bool("hasPendingOrder")}
    if filters["hasPendingOrder"] is not None and not can_view_orders:
        from .common import failure
        return failure("FORBIDDEN", "Purchase order access is required to filter by pending orders.", 403)
    return success(supplier_functions.list_suppliers(filters, page, page_size, can_view_orders))


@bp.post("")
@api_endpoint
@require_permissions("suppliers.manage")
def create_supplier():
    result = supplier_functions.create_supplier(_supplier_payload(get_json_object()), current_user_id())
    return success(supplier_functions.supplier_fields(result, "orders.view" in g.permissions), 201, "Supplier created.")


@bp.get("/<int:supplier_id>")
@api_endpoint
@require_permissions("suppliers.manage")
def get_supplier(supplier_id):
    result = supplier_functions.get_supplier(supplier_id)
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Supplier not found.")
    return success(supplier_functions.supplier_fields(result, "orders.view" in g.permissions))


@bp.put("/<int:supplier_id>")
@api_endpoint
@require_permissions("suppliers.manage")
def update_supplier(supplier_id):
    result = supplier_functions.update_supplier(supplier_id, _supplier_payload(get_json_object()), current_user_id())
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Supplier not found.")
    return success(supplier_functions.supplier_fields(result, "orders.view" in g.permissions), message="Supplier updated.")
