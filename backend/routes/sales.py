"""Sales and invoice endpoints."""
from flask import Blueprint, request
from functions import sales_functions
from functions.errors import RecordNotFound
from .common import (
    api_endpoint, auth_required, current_user_id, get_json_object, optional_string,
    pagination_args, positive_int, required_string, success,
)

bp = Blueprint("sales", __name__, url_prefix="/api/sales")
PAYMENT_METHODS = {"Cash", "UPI", "Card", "Credit"}


def _sale_payload(data):
    method = data.get("paymentMethod", "Cash")
    if method not in PAYMENT_METHODS:
        raise ValueError("paymentMethod must be Cash, UPI, Card or Credit.")
    lines = data.get("items")
    if not isinstance(lines, list) or not lines:
        raise ValueError("items must be a non-empty array.")
    normalized = []
    seen = set()
    for index, line in enumerate(lines):
        if not isinstance(line, dict):
            raise ValueError(f"items[{index}] must be an object.")
        medicine_id = positive_int(line.get("medicineId"), f"items[{index}].medicineId")
        if medicine_id in seen:
            raise ValueError("Each medicine should appear only once in the sale items array.")
        seen.add(medicine_id)
        normalized.append({
            "medicineId": medicine_id,
            "quantity": positive_int(line.get("quantity"), f"items[{index}].quantity"),
        })
    return {
        "customerName": optional_string(data, "customerName", 160) or "Walk-in customer",
        "customerPhone": optional_string(data, "customerPhone", 30),
        "paymentMethod": method,
        "notes": optional_string(data, "notes", 1000),
        "items": normalized,
    }


@bp.get("")
@api_endpoint
@auth_required
def list_sales():
    page, page_size = pagination_args()
    filters = {
        "q": (request.args.get("q") or "").strip(),
        "paymentStatus": request.args.get("paymentStatus", "all"),
        "paymentMethod": request.args.get("paymentMethod"),
        "from": request.args.get("from"),
        "to": request.args.get("to"),
    }
    return success(sales_functions.list_sales(filters, page, page_size))


@bp.post("")
@api_endpoint
@auth_required
def create_sale():
    result = sales_functions.create_sale(_sale_payload(get_json_object()), current_user_id())
    return success(result, 201, "Invoice created and stock updated.")


@bp.get("/<int:sale_id>")
@api_endpoint
@auth_required
def get_sale(sale_id):
    result = sales_functions.get_sale(sale_id)
    if result is None:
        raise RecordNotFound("Invoice not found.")
    return success(result)
