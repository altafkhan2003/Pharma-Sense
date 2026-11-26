"""Common transformations for data returned by the SQLite functions."""
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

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


def page(connection, query, args, number, size):
    total = connection.execute(f"SELECT COUNT(*) FROM ({query})", args).fetchone()[0]
    items = rows(connection.execute(f"{query} LIMIT ? OFFSET ?", (*args, size, (number - 1) * size)))
    return {"items": items, "total": total}


def day():
    return date.today().isoformat()


def date_bounds(filters):
    values = []
    for name in ("from", "to"):
        value = filters.get(name)
        values.append(date.fromisoformat(value).isoformat() if value else None)
    if all(values) and values[0] > values[1]:
        raise InvalidDataError("The start date must be on or before the end date.")
    return tuple(values)


def amount(value):
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def bounded_total(value, label):
    if not 0 <= value <= Decimal("9999999999.99"):
        raise InvalidDataError(f"{label} exceeds the supported monetary range.")


def next_number(connection, table, prefix):
    sequence = connection.execute("SELECT seq FROM sqlite_sequence WHERE name = ?", (table,)).fetchone()
    return f"{prefix}-{(sequence[0] if sequence else 0) + 1:06d}"
