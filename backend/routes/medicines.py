"""Medicine catalogue, batches and expiry endpoints."""
from flask import Blueprint, g
from database.db import get_db_connection
from functions import catalogue_review, inventory_functions, medicine_identity, sales_functions
from functions.pilot import phase5_enabled
from functions.errors import InvalidDataError
from functions.records import day
from .filters import expiry_filters, inventory_filters
from .common import (
    api_endpoint, failure, owner_required, require_permissions, money_amount, current_user_id, get_json_object, optional_bool, optional_string, pagination_args,
    positive_int, positive_number, query_bool, query_choice, query_text, required_string, success, iso_date,
)

bp = Blueprint("medicines", __name__, url_prefix="/api")


def _medicine_payload(data, creating=False):
    payload = {
        "name": required_string(data, "name", "Medicine name", 180),
        "sku": required_string(data, "sku", "SKU", 60).upper(),
        "brand": optional_string(data, "brand", 120),
        "category": optional_string(data, "category", 100),
        "dosageForm": optional_string(data, "dosageForm", 60),
        "packageQuantity": positive_int(data["packageQuantity"], "packageQuantity") if data.get("packageQuantity") is not None else None,
        "packageUnit": optional_string(data, "packageUnit", 40),
        "baseUnit": optional_string(data, "baseUnit", 40),
        "unit": required_string(data, "unit", "Unit", 40),
        "hsnCode": optional_string(data, "hsnCode", 20),
        "gstRate": positive_number(data["gstRate"], "gstRate", allow_zero=True, maximum=100) if data.get("gstRate") is not None else None,
        "sellingPrice": positive_number(data.get("sellingPrice"), "sellingPrice", allow_zero=True),
        "minimumStock": positive_int(data.get("minimumStock", 0), "minimumStock", allow_zero=True),
        "description": optional_string(data, "description", 1000),
        "looseSaleAllowed": optional_bool(data, "looseSaleAllowed", False),
        "unitSellingPrice": positive_number(data["unitSellingPrice"], "unitSellingPrice", allow_zero=True) if data.get("unitSellingPrice") is not None else None,
    }
    if creating:
        batch = data.get("initialBatch")
        if batch is None:
            return payload
        if not isinstance(batch, dict):
            raise ValueError("initialBatch must be an object when creating a medicine.")
        payload["initialBatch"] = {
            "batchNumber": required_string(batch, "batchNumber", "Batch number", 80),
            "expiryDate": iso_date(required_string(batch, "expiryDate", "Expiry date", 10), "Expiry date"),
            "quantityOnHand": positive_int(batch.get("quantityOnHand"), "quantityOnHand", allow_zero=True),
            "stockInBaseUnits": positive_int(batch.get("stockInBaseUnits"), "stockInBaseUnits", allow_zero=True),
            "purchasePrice": positive_number(batch["purchasePrice"], "purchasePrice", allow_zero=True) if batch.get("purchasePrice") is not None else None,
            "purchasePricePerPack": positive_number(batch["purchasePricePerPack"], "purchasePricePerPack", allow_zero=True) if batch.get("purchasePricePerPack") is not None else None,
            "mrp": float(money_amount(batch["mrp"], "MRP")) if batch.get("mrp") is not None else None,
            "supplierId": positive_int(batch["supplierId"], "supplierId") if batch.get("supplierId") is not None else None,
        }
    return payload


@bp.get("/medicines")
@api_endpoint
@require_permissions("inventory.view")
def list_medicines():
    page, page_size = pagination_args()
    result = inventory_functions.list_medicines(inventory_filters(), page, page_size)
    return success(result)


@bp.get("/medicines/name-matches")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def medicine_name_matches():
    return success(inventory_functions.list_medicine_name_matches(query_text(), *pagination_args()))


@bp.get("/medicines/brands")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def medicine_brands():
    return success(inventory_functions.list_medicine_brands(query_text(maximum=120)))


@bp.post("/medicines")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def create_medicine():
    data = get_json_object()
    payload = _medicine_payload(data, creating=True)
    if payload.get("initialBatch", {}).get("quantityOnHand") and "stock.adjust" not in g.permissions:
        from .common import failure
        return failure("FORBIDDEN", "Stock adjustment permission is required to enter opening quantities.", 403)
    result = inventory_functions.create_medicine(payload, current_user_id())
    return success(result, 201, "Medicine created.")


@bp.get("/medicines/<int:medicine_id>")
@api_endpoint
@require_permissions("inventory.view")
def get_medicine(medicine_id):
    result = inventory_functions.get_medicine(medicine_id)
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Medicine not found.")
    return success(result)


@bp.put("/medicines/<int:medicine_id>")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def update_medicine(medicine_id):
    result = inventory_functions.update_medicine(medicine_id, _medicine_payload(get_json_object()), current_user_id())
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Medicine not found.")
    return success(result, message="Medicine updated.")


@bp.get("/medicines/<int:medicine_id>/archive-check")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def archive_check(medicine_id):
    conn = get_db_connection()
    with conn:
        conn.execute("BEGIN")
        inventory_functions.require_medicine(conn, medicine_id, active=False)
        dependencies = inventory_functions.archive_dependencies(conn, medicine_id)
    return success({**dependencies, "openOrderCount": len(dependencies["openOrders"]),
                    "openOrders": dependencies["openOrders"] if "orders.view" in g.permissions else []})


@bp.post("/medicines/<int:medicine_id>/reactivate")
@api_endpoint
@owner_required
def reactivate_medicine(medicine_id):
    return success(inventory_functions.reactivate_medicine(medicine_id, current_user_id()))


@bp.delete("/medicines/<int:medicine_id>")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def deactivate_medicine(medicine_id):
    inventory_functions.deactivate_medicine(medicine_id, current_user_id())
    return success({"id": medicine_id, "isActive": False}, message="Medicine archived.")


@bp.get("/medicines/<int:medicine_id>/batches")
@api_endpoint
@require_permissions("inventory.view")
def list_batches(medicine_id):
    result = inventory_functions.list_medicine_batches(medicine_id)
    return success({"items": result})


@bp.post("/medicines/<int:medicine_id>/batches")
@api_endpoint
@require_permissions("inventory.view", "inventory.change")
def create_batch(medicine_id):
    data = get_json_object()
    payload = {
        "batchNumber": required_string(data, "batchNumber", "Batch number", 80),
        "expiryDate": iso_date(required_string(data, "expiryDate", "Expiry date", 10), "Expiry date"),
        "quantityOnHand": positive_int(data.get("quantityOnHand", 0), "quantityOnHand", allow_zero=True),
        "stockInBaseUnits": positive_int(data.get("stockInBaseUnits", 0), "stockInBaseUnits", allow_zero=True),
        "purchasePrice": positive_number(data["purchasePrice"], "purchasePrice", allow_zero=True) if data.get("purchasePrice") is not None else None,
        "purchasePricePerPack": positive_number(data["purchasePricePerPack"], "purchasePricePerPack", allow_zero=True) if data.get("purchasePricePerPack") is not None else None,
        "mrp": float(money_amount(data["mrp"], "MRP")) if data.get("mrp") is not None else None,
        "supplierId": positive_int(data["supplierId"], "supplierId") if data.get("supplierId") is not None else None,
    }
    if payload["quantityOnHand"] and "stock.adjust" not in g.permissions:
        from .common import failure
        return failure("FORBIDDEN", "Stock adjustment permission is required to enter opening quantities.", 403)
    result = inventory_functions.create_medicine_batch(medicine_id, payload, current_user_id())
    return success(result, 201, "Batch created.")


@bp.get("/expiry")
@api_endpoint
@require_permissions("inventory.view")
def expiry_alerts():
    page, page_size = pagination_args()
    return success(inventory_functions.list_expiry_alerts(expiry_filters(), page, page_size))


@bp.get("/inventory/notifications")
@api_endpoint
@require_permissions("inventory.view")
def inventory_notifications():
    return success(inventory_functions.inventory_notifications())


@bp.get("/sales/catalogue")
@api_endpoint
@require_permissions("sales.create")
def sale_catalogue():
    result = inventory_functions.list_sale_catalogue(
        query_text(), *pagination_args(), include_unavailable=query_bool("includeUnavailable", False),
    )
    return success(result)


@bp.get("/orders/catalogue")
@api_endpoint
@require_permissions("orders.create")
def order_catalogue():
    return success(inventory_functions.list_order_catalogue(query_text(), *pagination_args()))


@bp.post("/medicines/<int:medicine_id>/batches/<int:batch_id>/price-approval")
@api_endpoint
@owner_required
def approve_price(medicine_id, batch_id):
    data = get_json_object()
    limit = data.get("currentPriceLimit")
    approval = {
        "printedMrp": money_amount(data.get("printedMrp"), "Printed MRP"),
        "currentPriceLimit": money_amount(limit, "Current price limit") if limit is not None else None,
        "packQuantity": positive_int(data.get("packQuantity"), "Verified pack quantity"),
        "packUnit": required_string(data, "packUnit", "Verified pack unit", 40),
        "baseUnit": optional_string(data, "baseUnit", 40),
        "sourceReference": required_string(data, "sourceReference", "Price source reference", 500),
        "correctRecordedMrp": optional_bool(data, "correctRecordedMrp"),
    }
    return success(sales_functions.approve_lot_price(medicine_id, batch_id, approval, current_user_id()), 201)


@bp.get("/medicines/catalogue-review")
@api_endpoint
@owner_required
def catalogue_queue():
    return success(catalogue_review.review_queue(
        query_text(), query_choice("reason", tuple(catalogue_review.REASONS)), *pagination_args(),
    ))


def rate_review_payload(data):
    items = data.get("items")
    if not isinstance(items, list) or not 1 <= len(items) <= 200:
        raise InvalidDataError("Provide 1–200 SKU and GST rate pairs.")
    rates = []
    for item in items:
        if not isinstance(item, dict):
            raise InvalidDataError("Every rate row must contain a SKU and GST rate.")
        rates.append({
            "sku": required_string(item, "sku", "SKU", 60).upper(),
            "gstRate": positive_number(item.get("gstRate"), "GST rate", allow_zero=True, maximum=100),
        })
    replace = optional_bool(data, "replaceExisting")
    if replace and len(rates) != 1:
        raise InvalidDataError("Replace an existing verified rate one SKU at a time.")
    effective = iso_date(data.get("effectiveDate"), "Effective date")
    if effective > day():
        raise InvalidDataError("Use an effective date of today or earlier.")
    return {"items": rates, "replaceExisting": replace, "effectiveDate": effective,
            "sourceReference": required_string(data, "sourceReference", "GST source reference", 500)}


@bp.post("/medicines/catalogue-review/preview")
@api_endpoint
@owner_required
def preview_catalogue_rates():
    return success(catalogue_review.review_rates(rate_review_payload(get_json_object()), current_user_id()))


@bp.post("/medicines/catalogue-review/apply")
@api_endpoint
@owner_required
def apply_catalogue_rates():
    data = get_json_object()
    return success(catalogue_review.review_rates(
        rate_review_payload(data), current_user_id(), preview_id=required_string(data, "previewId", "Preview ID", 256),
    ))


@bp.get("/medicines/<int:medicine_id>/identity")
@api_endpoint
@owner_required
def medicine_identity_details(medicine_id):
    if not phase5_enabled():
        return failure("PILOT_DISABLED", "Medicine identity review is unavailable for this store.", 403)
    response, status = success(medicine_identity.get_identity(medicine_id))
    response.cache_control.no_store = True
    return response, status


@bp.put("/medicines/<int:medicine_id>/identity")
@api_endpoint
@owner_required
def review_medicine_identity(medicine_id):
    if not phase5_enabled():
        return failure("PILOT_DISABLED", "Medicine identity review is unavailable for this store.", 403)
    data = get_json_object()
    if "expectedRevision" not in data:
        raise InvalidDataError("Provide the reviewed identity revision.")
    revision = data["expectedRevision"]
    barcode = medicine_identity.normalize_barcode(optional_string(data, "barcode", 64))
    pack = data.get("pack")
    if barcode and not isinstance(pack, dict):
        raise InvalidDataError("Provide the reviewed pack quantity and units.")
    payload = {
        "expectedRevision": positive_int(revision, "Reviewed identity revision") if revision is not None else None,
        "strength": optional_string(data, "strength", 80),
        "activeIngredient": optional_string(data, "activeIngredient", 160),
        "barcode": barcode,
        "sourceReference": required_string(data, "sourceReference", "Evidence reference", 250),
        "pack": (
            positive_int(pack.get("quantity"), "Reviewed pack quantity"),
            required_string(pack, "packageUnit", "Reviewed pack unit", 40),
            optional_string(pack, "baseUnit", 40),
        ) if barcode else None,
    }
    return success(medicine_identity.approve_identity(medicine_id, payload, current_user_id()))
