"""Dashboard and report endpoints."""
from flask import Blueprint, g
from functions import report_functions
from .common import api_endpoint, auth_required, failure, pagination_args, query_bool, query_choice, query_dates, require_permissions, success
from .filters import expiry_filters, inventory_filters, order_filters, sales_filters

bp = Blueprint("reports", __name__, url_prefix="/api")
REPORTS = {
    "inventory": ("inventory.view", inventory_filters),
    "expiry": ("inventory.view", expiry_filters),
    "orders": ("orders.view", order_filters),
    "sales": ("sales.view", lambda: sales_filters("status")),
    "credit": ("sales.view", lambda: sales_filters("status")),
}


@bp.get("/dashboard/summary")
@api_endpoint
@auth_required
def dashboard_summary():
    result = report_functions.get_dashboard_summary(query_dates(), g.permissions)
    days = query_choice("days", ("7", "30", "90"))
    metric = query_choice("metric", ("sales", "invoices", "movements"), "sales")
    if days:
        chart = report_functions.dashboard_chart(int(days), metric, g.permissions)
        if chart is not None:
            result["chart"] = chart
    return success(result)


@bp.get("/reports/<report_type>")
@api_endpoint
@require_permissions("reports.view")
def report(report_type):
    if report_type not in REPORTS:
        return failure("VALIDATION_ERROR", "Choose an inventory, expiry, sales, credit or orders report.", 422)
    permission, filters = REPORTS[report_type]
    if permission not in g.permissions:
        return failure("FORBIDDEN", "Your account does not have access to records for this report.", 403)
    return success(report_functions.get_report(report_type, filters(), *pagination_args(), detail=query_bool("detail", False)))
