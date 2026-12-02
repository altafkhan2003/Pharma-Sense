"""Stock adjustment and movement-history endpoints."""
from flask import Blueprint, g
from functions import inventory_functions
from .common import api_endpoint, require_permissions, current_user_id, get_json_object, optional_string, operation_key, pagination_args, positive_int, query_choice, query_dates, query_id, required_string, success, whole_number

bp = Blueprint("stock", __name__, url_prefix="/api/stock")


@bp.post("/adjustments")
@api_endpoint
@require_permissions("inventory.view", "stock.adjust")
def adjust_stock():
    data = get_json_object()
    batch_id = positive_int(data.get("batchId"), "batchId")
    has_packs = "quantityChangePacks" in data
    key = "quantityChangePacks" if has_packs else "quantityChangeBaseUnits"
    if has_packs and "quantityChangeBaseUnits" in data:
        raise ValueError("Specify the change in packs or base units once.")
    delta = whole_number(data.get(key), key, -2_147_483_647, 2_147_483_647)
    if not delta:
        raise ValueError("The quantity change cannot be zero.")
    payload = {
        "batchId": batch_id, key: delta,
        "reason": required_string(data, "reason", "Reason", 250),
        "referenceType": optional_string(data, "referenceType", 40),
        "referenceId": positive_int(data["referenceId"], "referenceId") if data.get("referenceId") is not None else None,
    }
    result = inventory_functions.create_stock_adjustment(payload, current_user_id(), operation_key())
    return success(result, 201, "Stock adjusted.")


@bp.get("/movements")
@api_endpoint
@require_permissions("inventory.view")
def stock_movements():
    page, page_size = pagination_args()
    filters = {
        "medicineId": query_id("medicineId"), "batchId": query_id("batchId"),
        "movementType": query_choice("movementType", ("opening", "receipt", "sale", "adjustment")),
        **query_dates(),
    }
    result = inventory_functions.list_stock_movements(filters, page, page_size)
    for movement in result["items"]:
        needed = {"sale": "sales.view", "purchase_order": "orders.view", "purchase_receipt": "orders.view"}
        if movement["referenceType"] in needed and needed[movement["referenceType"]] not in g.permissions:
            movement["referenceId"] = None
            movement["referenceNumber"] = None
            if movement["movementType"] == "receipt":
                movement["reason"] = None
    return success(result)
