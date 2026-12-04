"""Common transformations for data returned by the SQLite functions."""
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from database.business_time import business_date
from .errors import InvalidDataError


def dto(row):
    if row is None:
        return None
    result = {}
    for key in row.keys():
        head, *rest = key.split("_")
        result[head + "".join(word.capitalize() for word in rest)] = row[key]
    return result


def rows(cursor):
    return [dto(row) for row in cursor]


def page(connection, query, args, number, size, *, total=None):
    if total is None:
        total = connection.execute(f"SELECT COUNT(*) FROM ({query})", args).fetchone()[0]
    offset = (number - 1) * size
    if isinstance(args, dict):
        items = rows(connection.execute(f"{query} LIMIT :limit OFFSET :offset", {**args, "limit": size, "offset": offset}))
    else:
        items = rows(connection.execute(f"{query} LIMIT ? OFFSET ?", (*args, size, offset)))
    return {"items": items, "total": total}


def day():
    return business_date().isoformat()


def date_bounds(filters):
    values = []
    for name in ("from", "to"):
        value = filters.get(name)
        values.append(date.fromisoformat(value).isoformat() if value else None)
    if all(values) and values[0] > values[1]:
        raise InvalidDataError("The start date must be on or before the end date.")
    return tuple(values)


def range_conditions(column, start, end):
    conditions = []
    if start is not None:
        conditions.append(f"{column} >= :start")
    if end is not None:
        conditions.append(f"{column} <= :end")
    return " AND ".join(conditions) or "1"


def amount(value):
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def bounded_total(value, label):
    if not 0 <= value <= Decimal("9999999999.99"):
        raise InvalidDataError(f"{label} exceeds the supported monetary range.")


def next_number(connection, table, prefix):
    sequence = connection.execute("SELECT seq FROM sqlite_sequence WHERE name = ?", (table,)).fetchone()
    return f"{prefix}-{(sequence[0] if sequence else 0) + 1:06d}"


def match_rank(*fields):
    """Case-insensitive literal match rank using the bound :search parameter."""
    exact = " OR ".join(f"lower({field}) = lower(:search)" for field in fields)
    prefix = " OR ".join(f"instr(lower({field}), lower(:search)) = 1" for field in fields)
    return f"CASE WHEN ({exact}) THEN 0 WHEN ({prefix}) THEN 1 ELSE 2 END"


def match_filter(*fields):
    return "(" + " OR ".join(f"instr(lower({field}), lower(:search)) > 0" for field in fields) + ")"


def search_page(connection, source, where, fields, query, number, size):
    rank = match_rank(*fields)
    args = {"search": query, "limit": size, "offset": (number - 1) * size}
    base = f"FROM ({source}) WHERE ({where}) AND {match_filter(*fields)}"
    return {
        "items": rows(connection.execute(f"""
            SELECT * {base} ORDER BY {rank}, name COLLATE NOCASE, id LIMIT :limit OFFSET :offset
        """, args)),
        "total": connection.execute(f"SELECT COUNT(*) {base}", args).fetchone()[0],
    }
