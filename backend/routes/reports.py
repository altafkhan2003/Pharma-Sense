"""Dashboard and report endpoints."""
from flask import Blueprint, current_app, g

from database.business_time import utc_timestamp
from database.db import read_snapshot
from functions import report_functions
from functions.records import day
from functions.pilot import payment_pilot_active
from .common import api_endpoint, auth_required, failure, pagination_args, query_bool, query_choice, query_dates, require_permissions, success
from .filters import expiry_filters, inventory_filters, order_filters, sales_filters

bp = Blueprint("reports", __name__, url_prefix="/api")
MAX_EXPORT_ROWS = 50_000
MAX_EXPORT_BYTES = 32 * 1024 * 1024
REPORTS = {
    "inventory": ("inventory.view", inventory_filters),
    "expiry": ("inventory.view", expiry_filters),
    "orders": ("orders.view", order_filters),
    "sales": ("sales.view", lambda: sales_filters("status")),
    "credit": ("sales.view", lambda: sales_filters("status")),
    "supplier-due": ("orders.view", order_filters),
}


@bp.get("/business-date")
@api_endpoint
@auth_required
def business_calendar():
    response, status = success({"businessDate": day(), "timeZone": current_app.config["BUSINESS_TIMEZONE"]})
    response.headers["Cache-Control"] = "private, no-store"
    return response, status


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
    return read_report(report_type)


@bp.get("/reports/<report_type>/snapshot")
@api_endpoint
@require_permissions("reports.view")
def report_snapshot(report_type):
    return read_report(report_type, snapshot=True)


def read_report(report_type, *, snapshot=False):
    if report_type not in REPORTS:
        return failure("VALIDATION_ERROR", "Choose an inventory, expiry, sales, credit or orders report.", 422)
    if report_type == "supplier-due" and not payment_pilot_active():
        return failure("PILOT_DISABLED", "The supplier due report is unavailable for this store.", 403)
    permission, filters = REPORTS[report_type]
    if permission not in g.permissions:
        return failure("FORBIDDEN", "Your account does not have access to records for this report.", 403)
    values, detail = filters(), query_bool("detail", False)
    if not snapshot:
        return success(report_functions.get_report(report_type, values, *pagination_args(), detail=detail))
    with read_snapshot() as connection:
        # SQLite establishes a deferred transaction's snapshot on the first read.
        connection.execute("SELECT identity FROM store_identity WHERE singleton = 1").fetchone()
        snapshot_at = utc_timestamp()
        result = report_functions.get_report(report_type, values, 1, MAX_EXPORT_ROWS, detail=detail)
    if result["total"] > MAX_EXPORT_ROWS:
        return export_limit()
    response, status = success({
        "items": result["items"], "total": result["total"],
        "snapshotAt": snapshot_at, "businessDate": day(),
    })
    response.headers["Cache-Control"] = "private, no-store"
    if response.calculate_content_length() > MAX_EXPORT_BYTES:
        return export_limit()
    return response, status


def export_limit():
    return failure("EXPORT_LIMIT", "This report is too large to export. Narrow the report filters.", 422)
