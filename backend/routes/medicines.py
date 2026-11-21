"""Medicine catalogue, batches and expiry endpoints."""
from flask import Blueprint, request
from functions import inventory_functions
from .common import (
    api_endpoint, auth_required, get_json_object, optional_bool, optional_string, pagination_args,
    positive_int, positive_number, required_string, success, iso_date,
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
        "gstRate": positive_number(data["gstRate"], "gstRate", allow_zero=True) if data.get("gstRate") is not None else None,
        "sellingPrice": positive_number(data.get("sellingPrice"), "sellingPrice", allow_zero=True),
        "minimumStock": positive_int(data.get("minimumStock", 0), "minimumStock", allow_zero=True),
        "description": optional_string(data, "description", 1000),
        "looseSaleAllowed": optional_bool(data, "looseSaleAllowed", False),
        "unitSellingPrice": positive_number(data["unitSellingPrice"], "unitSellingPrice", allow_zero=True) if data.get("unitSellingPrice") is not None else None,
    }
    if creating:
        batch = data.get("initialBatch")
        if not isinstance(batch, dict):
            raise ValueError("initialBatch must be an object when creating a medicine.")
        payload["initialBatch"] = {
            "batchNumber": required_string(batch, "batchNumber", "Batch number", 80),
            "expiryDate": iso_date(required_string(batch, "expiryDate", "Expiry date", 10), "Expiry date"),
            "quantityOnHand": positive_int(batch.get("quantityOnHand"), "quantityOnHand", allow_zero=True),
            "stockInBaseUnits": positive_int(batch.get("stockInBaseUnits"), "stockInBaseUnits", allow_zero=True),
            "purchasePrice": positive_number(batch["purchasePrice"], "purchasePrice", allow_zero=True) if batch.get("purchasePrice") is not None else None,
            "purchasePricePerPack": positive_number(batch["purchasePricePerPack"], "purchasePricePerPack", allow_zero=True) if batch.get("purchasePricePerPack") is not None else None,
            "mrp": positive_number(batch["mrp"], "mrp", allow_zero=True) if batch.get("mrp") is not None else None,
            "supplierId": positive_int(batch["supplierId"], "supplierId") if batch.get("supplierId") is not None else None,
        }
    return payload


@bp.get("/medicines")
@api_endpoint
@auth_required
def list_medicines():
    page, page_size = pagination_args()
    filters = {
        "q": (request.args.get("q") or "").strip(),
        "category": request.args.get("category"),
        "status": request.args.get("status", "all"),
        "includeInactive": request.args.get("includeInactive", "false").lower() == "true",
    }
    result = inventory_functions.list_medicines(filters, page, page_size)
    return success(result)


@bp.post("/medicines")
@api_endpoint
@auth_required
def create_medicine():
    from .common import current_user_id
    data = get_json_object()
    payload = _medicine_payload(data, creating=True)
    result = inventory_functions.create_medicine(payload, current_user_id())
    return success(result, 201, "Medicine created.")


@bp.get("/medicines/<int:medicine_id>")
@api_endpoint
@auth_required
def get_medicine(medicine_id):
    result = inventory_functions.get_medicine(medicine_id)
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Medicine not found.")
    return success(result)


@bp.put("/medicines/<int:medicine_id>")
@api_endpoint
@auth_required
def update_medicine(medicine_id):
    from .common import current_user_id
    result = inventory_functions.update_medicine(medicine_id, _medicine_payload(get_json_object()), current_user_id())
    if result is None:
        from functions.errors import RecordNotFound
        raise RecordNotFound("Medicine not found.")
    return success(result, message="Medicine updated.")


@bp.delete("/medicines/<int:medicine_id>")
@api_endpoint
@auth_required
def deactivate_medicine(medicine_id):
    from .common import current_user_id
    if not inventory_functions.deactivate_medicine(medicine_id, current_user_id()):
        from functions.errors import RecordNotFound
        raise RecordNotFound("Medicine not found.")
    return success({"id": medicine_id, "isActive": False}, message="Medicine deactivated.")


@bp.get("/medicines/<int:medicine_id>/batches")
@api_endpoint
@auth_required
def list_batches(medicine_id):
    result = inventory_functions.list_medicine_batches(medicine_id)
    return success({"items": result})


@bp.post("/medicines/<int:medicine_id>/batches")
@api_endpoint
@auth_required
def create_batch(medicine_id):
    from .common import current_user_id
    data = get_json_object()
    payload = {
        "batchNumber": required_string(data, "batchNumber", "Batch number", 80),
        "expiryDate": iso_date(required_string(data, "expiryDate", "Expiry date", 10), "Expiry date"),
        "quantityOnHand": positive_int(data.get("quantityOnHand", 0), "quantityOnHand", allow_zero=True),
        "stockInBaseUnits": positive_int(data.get("stockInBaseUnits", 0), "stockInBaseUnits", allow_zero=True),
        "purchasePrice": positive_number(data["purchasePrice"], "purchasePrice", allow_zero=True) if data.get("purchasePrice") is not None else None,
        "purchasePricePerPack": positive_number(data["purchasePricePerPack"], "purchasePricePerPack", allow_zero=True) if data.get("purchasePricePerPack") is not None else None,
        "mrp": positive_number(data["mrp"], "mrp", allow_zero=True) if data.get("mrp") is not None else None,
        "supplierId": positive_int(data["supplierId"], "supplierId") if data.get("supplierId") is not None else None,
    }
    result = inventory_functions.create_medicine_batch(medicine_id, payload, current_user_id())
    return success(result, 201, "Batch created.")


@bp.get("/expiry")
@api_endpoint
@auth_required
def expiry_alerts():
    page, page_size = pagination_args()
    filters = {
        "q": (request.args.get("q") or "").strip(),
        "status": request.args.get("status", "all"),
        "days": request.args.get("days"),
    }
    return success(inventory_functions.list_expiry_alerts(filters, page, page_size))
