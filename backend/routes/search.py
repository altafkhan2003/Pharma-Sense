"""Global search endpoint used by the existing GlobalSearch component."""
from flask import Blueprint, g, request
from functions import search_functions
from .common import api_endpoint, auth_required, positive_int, query_text, success

bp = Blueprint("search", __name__, url_prefix="/api/search")


@bp.get("")
@api_endpoint
@auth_required
def search():
    query = query_text()
    limit = positive_int(request.args.get("limit", "10"), "limit", maximum=50)
    if not query:
        return success({"items": []})
    return success({"items": search_functions.search_records(query, limit, g.permissions)})
