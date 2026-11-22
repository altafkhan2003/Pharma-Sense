"""Stock adjustment and movement-history endpoints."""
from flask import Blueprint, request
from functions import inventory_functions
from .common import api_endpoint, auth_required, current_user_id, get_json_object, optional_string, pagination_args, positive_int, required_string, success

bp = Blueprint("stock", __name__, url_prefix="/api/stock")


@bp.post("/adjustments")
@api_endpoint
@auth_required
def adjust_stock():
    data = get_json_object()
    batch_id = positive_int(data.get("batchId"), "batchId")
    delta = data.get("quantityChangeBaseUnits")
    if isinstance(delta, bool):
        raise ValueError("quantityChangeBaseUnits must be a non-zero whole number.")
    try:
        delta = int(delta)
    except (TypeError, ValueError):
        raise ValueError("quantityChangeBaseUnits must be a non-zero whole number.")
    if isinstance(data.get("quantityChangeBaseUnits"), float) and not data["quantityChangeBaseUnits"].is_integer():
        raise ValueError("quantityChangeBaseUnits must be a whole number.")
    if delta == 0:
        raise ValueError("quantityChangeBaseUnits cannot be zero.")
    payload = {
        "batchId": batch_id,
        "quantityChangeBaseUnits": delta,
        "reason": required_string(data, "reason", "Reason", 250),
        "referenceType": optional_string(data, "referenceType", 40),
        "referenceId": positive_int(data["referenceId"], "referenceId") if data.get("referenceId") is not None else None,
    }
    result = inventory_functions.create_stock_adjustment(payload, current_user_id())
    return success(result, 201, "Stock adjusted.")


@bp.get("/movements")
@api_endpoint
@auth_required
def stock_movements():
    page, page_size = pagination_args()
    filters = {
        "medicineId": request.args.get("medicineId"),
        "batchId": request.args.get("batchId"),
        "movementType": request.args.get("movementType"),
        "from": request.args.get("from"),
        "to": request.args.get("to"),
    }
    return success(inventory_functions.list_stock_movements(filters, page, page_size))
