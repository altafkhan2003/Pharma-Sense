"""Purchase-order endpoints, including partial/full receipt."""
from flask import Blueprint, request
from functions import order_functions
from functions.errors import RecordNotFound
from .common import (
    api_endpoint, auth_required, current_user_id, get_json_object, optional_string,
    pagination_args, positive_int, positive_number, required_string, success, iso_date,
)

bp = Blueprint("orders", __name__, url_prefix="/api/orders")


def _order_payload(data):
    supplier_id = positive_int(data.get("supplierId"), "supplierId")
    expected = iso_date(required_string(data, "expectedDeliveryDate", "Expected delivery date", 10), "Expected delivery date")
    lines = data.get("items")
    if not isinstance(lines, list) or not lines:
        raise ValueError("items must be a non-empty array.")
    normalized = []
    for index, line in enumerate(lines, start=1):
        if not isinstance(line, dict):
            raise ValueError(f"items[{index - 1}] must be an object.")
        normalized.append({
            "medicineId": positive_int(line.get("medicineId"), f"items[{index - 1}].medicineId"),
            "quantity": positive_int(line.get("quantity"), f"items[{index - 1}].quantity"),
            "unitCost": positive_number(line.get("unitCost"), f"items[{index - 1}].unitCost", allow_zero=True),
            "taxRate": positive_number(line.get("taxRate", 0), f"items[{index - 1}].taxRate", allow_zero=True),
            "discountAmount": positive_number(line.get("discountAmount", 0), f"items[{index - 1}].discountAmount", allow_zero=True),
        })
    return {
        "supplierId": supplier_id,
        "expectedDeliveryDate": expected,
        "notes": optional_string(data, "notes", 1000),
        "items": normalized,
    }


@bp.get("")
@api_endpoint
@auth_required
def list_orders():
    page, page_size = pagination_args()
    filters = {
        "q": (request.args.get("q") or "").strip(),
        "status": request.args.get("status", "all"),
        "supplierId": request.args.get("supplierId"),
        "from": request.args.get("from"),
        "to": request.args.get("to"),
    }
    return success(order_functions.list_purchase_orders(filters, page, page_size))


@bp.post("")
@api_endpoint
@auth_required
def create_order():
    result = order_functions.create_purchase_order(_order_payload(get_json_object()), current_user_id())
    return success(result, 201, "Purchase order created. Stock changes only when goods are received.")


@bp.get("/<int:order_id>")
@api_endpoint
@auth_required
def get_order(order_id):
    result = order_functions.get_purchase_order(order_id)
    if result is None:
        raise RecordNotFound("Purchase order not found.")
    return success(result)


@bp.post("/<int:order_id>/receive")
@api_endpoint
@auth_required
def receive_order(order_id):
    data = get_json_object()
    lines = data.get("items")
    if not isinstance(lines, list) or not lines:
        raise ValueError("items must be a non-empty array of received order lines.")
    normalized = []
    for index, line in enumerate(lines):
        if not isinstance(line, dict):
            raise ValueError(f"items[{index}] must be an object.")
        normalized.append({
            "purchaseOrderItemId": positive_int(line.get("purchaseOrderItemId"), f"items[{index}].purchaseOrderItemId"),
            "quantityReceived": positive_int(line.get("quantityReceived"), f"items[{index}].quantityReceived"),
            "batchNumber": required_string(line, "batchNumber", f"items[{index}].batchNumber", 80),
            "expiryDate": iso_date(required_string(line, "expiryDate", f"items[{index}].expiryDate", 10), f"items[{index}].expiryDate"),
            "mrp": positive_number(line["mrp"], f"items[{index}].mrp", allow_zero=True) if line.get("mrp") is not None else None,
            "purchasePrice": positive_number(line["purchasePrice"], f"items[{index}].purchasePrice", allow_zero=True) if line.get("purchasePrice") is not None else None,
        })
    payload = {
        "items": normalized,
        "supplierInvoiceNumber": optional_string(data, "supplierInvoiceNumber", 80),
        "notes": optional_string(data, "notes", 1000),
    }
    result = order_functions.receive_purchase_order(order_id, payload, current_user_id())
    if result is None:
        raise RecordNotFound("Purchase order not found.")
    return success(result, message="Purchase order receipt recorded.")
