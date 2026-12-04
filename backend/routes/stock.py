"""Stock adjustment and movement-history endpoints."""
import re
from flask import Blueprint, g
from functions import batch_quality, inventory_functions
from functions.errors import InvalidDataError
from functions.pilot import phase5_enabled
from .common import api_endpoint, require_permissions, current_user_id, get_json_object, failure, optional_string, owner_required, operation_key, pagination_args, positive_int, query_choice, query_dates, query_id, required_string, success, whole_number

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
    reference = optional_string(data, "referenceType", 40)
    if delta > 0 and reference and phase5_enabled():
        reference_words = set(re.findall(r"[a-z]+", reference.casefold()))
        if reference_words & {"return", "returns", "refund", "void", "reversal"}:
            raise InvalidDataError("Returned items cannot be added through a stock adjustment.")
    payload = {
        "batchId": batch_id, key: delta,
        "reason": required_string(data, "reason", "Reason", 250),
        "referenceType": reference,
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
        "movementType": query_choice("movementType", ("opening", "receipt", "sale", "adjustment", "disposal")),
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


@bp.post("/batches/<int:batch_id>/quality")
@api_endpoint
@owner_required
def change_batch_quality(batch_id):
    if not phase5_enabled():
        return failure("PILOT_DISABLED", "Batch quality operations are unavailable for this store.", 403)
    data = get_json_object()
    action, kind = data.get("action"), data.get("holdKind")
    if action not in ("hold", "release", "dispose"):
        raise InvalidDataError("Choose hold, release, or dispose.")
    if action == "hold" and kind not in ("quality", "recall", "expired"):
        raise InvalidDataError("Choose a hold reason.")
    expected = data.get("expectedStatus")
    if expected not in ("available", "held", "disposed"):
        raise InvalidDataError("Review the batch status before submitting.")
    if "expectedEventId" not in data:
        raise InvalidDataError("Review the current batch quality event before submitting.")
    event = data["expectedEventId"]
    payload = {
        "expectedEventId": positive_int(event, "Reviewed quality event") if event is not None else None,
        "action": action, "holdKind": kind if action == "hold" else None, "expectedStatus": expected,
        "expectedUnits": positive_int(data.get("expectedUnits"), "Reviewed base-unit quantity", allow_zero=True),
        "sourceReference": required_string(data, "sourceReference", "Evidence reference", 250),
    }
    return success(batch_quality.record_quality(batch_id, payload, current_user_id(), operation_key()), 201)


@bp.get("/batches/<int:batch_id>/quality")
@api_endpoint
@owner_required
def get_batch_quality(batch_id):
    response, status = success(batch_quality.quality_history(batch_id, *pagination_args()))
    response.cache_control.no_store = True
    return response, status
