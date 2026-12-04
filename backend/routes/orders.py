"""Purchase-order endpoints, including partial/full receipt."""
from flask import Blueprint
from functions import order_functions, supplier_functions
from .filters import order_filters
from functions.errors import InvalidDataError, RecordNotFound
from .common import (
    api_endpoint, owner_required, money_amount, require_permissions, current_user_id, get_json_object, optional_string,
    operation_key, pagination_args, query_id, query_text, positive_int, positive_number, required_string, success, iso_date,
)

bp = Blueprint("orders", __name__, url_prefix="/api/orders")


def _order_payload(data):
    supplier_id = positive_int(data.get("supplierId"), "supplierId")
    expected = iso_date(required_string(data, "expectedDeliveryDate", "Expected delivery date", 10), "Expected delivery date")
    lines = data.get("items")
    if not isinstance(lines, list) or not 1 <= len(lines) <= 200:
        raise ValueError("items must contain 1–200 lines.")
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
@require_permissions("orders.view")
def list_orders():
    page, page_size = pagination_args()
    return success(order_functions.list_purchase_orders(order_filters(), page, page_size))


@bp.post("")
@api_endpoint
@require_permissions("orders.create")
def create_order():
    result = order_functions.create_purchase_order(_order_payload(get_json_object()), current_user_id(), operation_key())
    return success(result, 201, "Purchase order created. Stock changes only when goods are received.")


@bp.get("/<int:order_id>")
@api_endpoint
@require_permissions("orders.view")
def get_order(order_id):
    result = order_functions.get_purchase_order(order_id)
    if result is None:
        raise RecordNotFound("Purchase order not found.")
    return success(result)


@bp.post("/<int:order_id>/receive")
@api_endpoint
@require_permissions("orders.view", "orders.receive")
def receive_order(order_id):
    data = get_json_object()
    lines = data.get("items")
    if not isinstance(lines, list) or not 1 <= len(lines) <= 200:
        raise ValueError("items must contain 1–200 received order lines.")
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
    result = order_functions.receive_purchase_order(order_id, payload, current_user_id(), operation_key())
    return success(result, message="Purchase order receipt recorded.")


@bp.get("/suppliers")
@api_endpoint
@require_permissions("orders.create")
def order_suppliers():
    return success(supplier_functions.list_order_suppliers(query_text(), *pagination_args()))



@bp.get("/catalogue/<int:medicine_id>/purchase-cost")
@api_endpoint
@require_permissions("orders.create")
def purchase_cost(medicine_id):
    supplier_id = query_id("supplierId")
    if supplier_id is None:
        return success(order_functions.latest_purchase_cost(medicine_id))
    return success(order_functions.supplier_purchase_cost(medicine_id, supplier_id))


@bp.patch("/<int:order_id>/status")
@api_endpoint
@require_permissions("orders.view", "orders.receive")
def transition_order(order_id):
    status = required_string(get_json_object(), "status", "Status", 20)
    if status not in ("in_transit", "cancelled"):
        raise InvalidDataError("Choose In Transit or Cancelled.")
    return success(order_functions.transition_order(order_id, status, current_user_id()))


@bp.post("/<int:order_id>/short-close")
@api_endpoint
@owner_required
def short_close(order_id):
    data = get_json_object()
    payload = {
        "reason": required_string(data, "reason", "Short-close reason", 500),
        "expectedReceivedPacks": positive_int(data.get("expectedReceivedPacks"), "Reviewed received quantity"),
    }
    return success(order_functions.short_close(order_id, payload, current_user_id(), operation_key()))


@bp.post("/<int:order_id>/payable")
@api_endpoint
@owner_required
def approve_payable(order_id):
    data = get_json_object()
    basis = data.get("basis")
    if basis not in ("receipts", "invoice"):
        raise InvalidDataError("Choose receipts or supplier invoice as the approval source.")
    if "previousApprovalId" not in data:
        raise InvalidDataError("Supply the previous payable approval ID, or null for the first approval.")
    previous = data["previousApprovalId"]
    payload = {
        "basis": basis,
        "amount": money_amount(data.get("amount"), "Approved amount"),
        "sourceReference": required_string(data, "sourceReference", "Approval source reference", 500),
        "previousApprovalId": positive_int(previous, "Previous approval") if previous is not None else None,
    }
    return success(order_functions.approve_payable(order_id, payload, current_user_id()), 201)


@bp.post("/<int:order_id>/payment")
@api_endpoint
@require_permissions("orders.view", "suppliers.manage")
def pay_supplier(order_id):
    data = get_json_object()
    method = required_string(data, "method", "Payment method", 10)
    if method not in ("Cash", "UPI", "Card"):
        raise InvalidDataError("Choose Cash, UPI or Card.")
    payload = {"method": method}
    if "payableApprovalId" in data:
        payload["payableApprovalId"] = positive_int(data["payableApprovalId"], "Payable approval")
    return success(order_functions.pay_supplier(order_id, payload, current_user_id(), operation_key()),
                   message="Supplier payment recorded.")
