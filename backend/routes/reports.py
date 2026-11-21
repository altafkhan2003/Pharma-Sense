"""Dashboard and reports endpoints."""
from flask import Blueprint, request
from functions import report_functions
from .common import api_endpoint, auth_required, pagination_args, success

bp = Blueprint("reports", __name__, url_prefix="/api")


@bp.get("/dashboard/summary")
@api_endpoint
@auth_required
def dashboard_summary():
    filters = {"from": request.args.get("from"), "to": request.args.get("to")}
    return success(report_functions.get_dashboard_summary(filters))


@bp.get("/reports/<report_type>")
@api_endpoint
@auth_required
def report(report_type):
    if report_type not in {"inventory", "sales", "orders"}:
        from .common import failure
        return failure("VALIDATION_ERROR", "report_type must be inventory, sales or orders.", 422)
    page, page_size = pagination_args()
    filters = {
        "status": request.args.get("status"),
        "from": request.args.get("from"),
        "to": request.args.get("to"),
        "q": (request.args.get("q") or "").strip(),
    }
    return success(report_functions.get_report(report_type, filters, page, page_size))
