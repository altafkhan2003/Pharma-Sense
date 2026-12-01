"""Global search endpoint used by the existing GlobalSearch component."""
from flask import Blueprint, request
from functions import search_functions
from .common import api_endpoint, auth_required, success

bp = Blueprint("search", __name__, url_prefix="/api/search")


@bp.get("")
@api_endpoint
@auth_required
def search():
    query = (request.args.get("q") or "").strip()
    if not query:
        return success({"items": []})
    try:
        limit = int(request.args.get("limit", "10"))
    except ValueError:
        from .common import failure
        return failure("VALIDATION_ERROR", "limit must be a whole number.", 422)
    if not 1 <= limit <= 50:
        from .common import failure
        return failure("VALIDATION_ERROR", "limit must be between 1 and 50.", 422)
    return success({"items": search_functions.search_records(query, limit)})
