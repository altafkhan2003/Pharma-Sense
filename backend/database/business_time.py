"""Store calendar dates and explicitly UTC event timestamps."""
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from flask import current_app, g, has_app_context

from config import Config


def configure_business_timezone(name):
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError) as error:
        raise ValueError("Set PHARMASENSE_BUSINESS_TIMEZONE to a valid IANA time zone.") from error


def now():
    return datetime.now(timezone.utc)


def utc_timestamp(instant=None):
    return (instant or now()).astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def business_zone():
    return current_app.config["BUSINESS_ZONE"] if has_app_context() else configure_business_timezone(Config.BUSINESS_TIMEZONE)


def business_date():
    if not has_app_context():
        return now().astimezone(business_zone()).date()
    if "pharmasense_business_date" not in g:
        g.pharmasense_business_date = now().astimezone(business_zone()).date()
    return g.pharmasense_business_date


def business_midnight(day):
    return utc_timestamp(datetime.combine(day, time.min, business_zone()))


def event_date(value, zone):
    if not value:
        return None
    try:
        stamp = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if stamp.tzinfo is not None:
            return stamp.astimezone(zone).date().isoformat()
        # Legacy values have no reliable timezone. Use their recorded calendar date.
        return date.fromisoformat(value[:10]).isoformat()
    except (TypeError, ValueError, OverflowError):
        return None


def register_calendar(connection):
    zone = business_zone()
    day = business_date().isoformat()
    connection.create_function("business_day", 0, lambda: day, deterministic=True)
    connection.create_function("event_day", 1, lambda value: event_date(value, zone), deterministic=True)
    connection.create_function("utc_now", 0, utc_timestamp)
