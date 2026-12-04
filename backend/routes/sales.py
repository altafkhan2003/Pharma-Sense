"""Sales and invoice endpoints."""
import re

from flask import Blueprint, send_file
from functions import sales_functions
from functions.invoice_pdf import invoice_pdf
from functions.pilot import payment_policy
from .filters import PAYMENT_METHODS, sales_filters
from functions.errors import RecordNotFound
from .common import (
    api_endpoint, require_permissions, current_user_id, get_json_object, optional_string,
    operation_key, pagination_args, positive_int, query_bool, required_string, success,
)

bp = Blueprint("sales", __name__, url_prefix="/api/sales")


def _sale_items(data):
    lines = data.get("items")
    if not isinstance(lines, list) or not 1 <= len(lines) <= 200:
        raise ValueError("items must contain 1–200 lines.")
    normalized = []
    seen = set()
    for index, line in enumerate(lines):
        if not isinstance(line, dict):
            raise ValueError(f"items[{index}] must be an object.")
        medicine_id = positive_int(line.get("medicineId"), f"items[{index}].medicineId")
        if medicine_id in seen:
            raise ValueError("Each medicine should appear only once in the sale items array.")
        seen.add(medicine_id)
        mode = line.get("quantityMode", "pack")
        if mode not in ("pack", "loose"):
            raise ValueError("Choose pack or loose for quantityMode.")
        normalized.append({
            **({"quantityMode": mode} if mode == "loose" else {}),
            "medicineId": medicine_id,
            "quantity": positive_int(line.get("quantity"), f"items[{index}].quantity"),
        })
    return normalized


def _sale_payload(data):
    method = data.get("paymentMethod", "Cash")
    if method not in PAYMENT_METHODS:
        raise ValueError("paymentMethod must be Cash, UPI, Card or Credit.")
    quote = optional_string(data, "quoteId", 129)
    if quote and not re.fullmatch(r"[0-9a-f]{64}\.[0-9a-f]{64}", quote):
        raise ValueError("Provide the quote ID from the sale preview.")
    customer = optional_string(data, "customerName", 160)
    phone = optional_string(data, "customerPhone", 30)
    if method == "Credit" and (not customer or not phone):
        raise ValueError("Customer name and phone are required for Credit.")
    return {
        "customerName": customer or "Walk-in customer",
        "customerPhone": phone,
        "paymentMethod": method,
        "notes": optional_string(data, "notes", 1000),
        "items": _sale_items(data),
        **({"quoteId": quote} if quote else {}),
    }


@bp.get("")
@api_endpoint
@require_permissions("sales.view")
def list_sales():
    page, page_size = pagination_args()
    filters = sales_filters()
    filters["creditDue"] = payment_policy() != "legacy" and query_bool("creditDue", False)
    return success(sales_functions.list_sales(filters, page, page_size))


@bp.post("/preview")
@api_endpoint
@require_permissions("sales.create")
def preview_sale():
    response, status = success(sales_functions.preview_sale(_sale_items(get_json_object())))
    response.cache_control.no_store = True
    return response, status


@bp.post("")
@api_endpoint
@require_permissions("sales.create")
def create_sale():
    result = sales_functions.create_sale(_sale_payload(get_json_object()), current_user_id(), operation_key())
    return success(result, 201, "Invoice created and stock updated.")


@bp.post("/resolve-intent")
@api_endpoint
@require_permissions("sales.create")
def resolve_sale_intent():
    response, status = success(sales_functions.resolve_sale_intent(current_user_id(), operation_key()))
    response.cache_control.no_store = True
    return response, status


@bp.get("/<int:sale_id>")
@api_endpoint
@require_permissions("sales.view")
def get_sale(sale_id):
    result = sales_functions.get_sale(sale_id)
    if result is None:
        raise RecordNotFound("Invoice not found.")
    return success(result)


@bp.get("/<int:sale_id>/pdf")
@api_endpoint
@require_permissions("sales.view")
def download_sale_pdf(sale_id):
    result = sales_functions.get_sale(sale_id)
    if result is None:
        raise RecordNotFound("Invoice not found.")
    response = send_file(invoice_pdf(result), mimetype="application/pdf", as_attachment=True,
                         download_name=f"{result['invoiceNumber']}.pdf")
    response.headers["Cache-Control"] = "private, no-store"
    return response


@bp.post("/<int:sale_id>/settlement")
@api_endpoint
@require_permissions("sales.view")
def settle_credit(sale_id):
    method = required_string(get_json_object(), "method", "Payment method", 10)
    if method not in ("Cash", "UPI", "Card"):
        raise ValueError("Choose Cash, UPI or Card.")
    return success(sales_functions.settle_credit(sale_id, method, current_user_id(), operation_key()),
                   message="Credit payment recorded.")
