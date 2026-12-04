"""Owner review of sale readiness and sourced GST changes."""
import hashlib
import json

from flask import current_app
from itsdangerous import BadData, URLSafeTimedSerializer

from database.db import get_db_connection, transaction
from .admin_audit import record_event
from .errors import DomainConflict
from .records import day, page

REASONS = {
    "gst_missing": "GST rate needs verification",
    "pack_missing": "Configure the sale pack and units",
    "price_missing": "Configure prices for the enabled sale units",
    "lot_unapproved": "Approve prices for unexpired stock",
    "stock_mismatch": "Reconcile pack and base-unit stock",
    "expired_only": "On-hand stock has expired",
    "no_stock": "No on-hand stock",
    "hsn_missing": "HSN needs review for GST invoices",
}


def review_queue(query, reason, number, size):
    conn = get_db_connection()
    readiness = """
        WITH stock AS (
            SELECT b.medicine_id, SUM(MAX(b.stock_in_base_units, 0)) AS on_hand,
                SUM(CASE WHEN b.expiry_date >= :today THEN MAX(b.stock_in_base_units, 0) ELSE 0 END) AS current_units,
                MAX(CASE WHEN b.stock_in_base_units > 0 AND b.expiry_date >= :today AND
                    (p.id IS NULL OR p.printed_mrp IS NOT b.mrp OR p.pack_quantity IS NOT m.package_quantity
                     OR p.pack_unit IS NOT m.package_unit OR p.base_unit IS NOT m.base_unit) THEN 1 ELSE 0 END) AS lot_unapproved,
                MAX(CASE WHEN b.stock_in_base_units < 0 OR b.quantity_on_hand < 0 OR
                    b.stock_in_base_units / COALESCE(NULLIF(m.package_quantity, 0), 1) <> b.quantity_on_hand
                    THEN 1 ELSE 0 END) AS stock_mismatch
            FROM medicine_batches b JOIN medicines m ON m.id = b.medicine_id
            LEFT JOIN lot_price_approvals p ON p.id = (
                SELECT id FROM lot_price_approvals WHERE batch_id = b.id ORDER BY id DESC LIMIT 1)
            GROUP BY b.medicine_id
        )
        SELECT m.id, m.sku, m.name, m.gst_rate, m.hsn_code, m.package_unit,
            COALESCE(s.on_hand, 0) AS on_hand, COALESCE(s.current_units, 0) AS current_units,
            (m.gst_rate IS NULL OR m.gst_rate NOT BETWEEN 0 AND 100) AS gst_missing,
            (m.catalogue_only OR m.package_quantity IS NULL OR m.package_quantity <= 0
                OR NULLIF(trim(m.package_unit),'') IS NULL) AS pack_missing,
            (m.selling_price IS NULL OR m.selling_price < 0 OR (m.loose_sale_allowed AND
                (m.unit_selling_price IS NULL OR m.unit_selling_price < 0 OR NULLIF(trim(m.base_unit),'') IS NULL))) AS price_missing,
            COALESCE(s.lot_unapproved, 0) AS lot_unapproved, COALESCE(s.stock_mismatch, 0) AS stock_mismatch,
            (COALESCE(s.on_hand, 0) > 0 AND COALESCE(s.current_units, 0) = 0) AS expired_only,
            (COALESCE(s.on_hand, 0) = 0) AS no_stock,
            (m.hsn_code IS NULL OR length(trim(m.hsn_code)) NOT IN (4, 6, 8)
                OR trim(m.hsn_code) GLOB '*[^0-9]*') AS hsn_missing
        FROM medicines m LEFT JOIN stock s ON s.medicine_id = m.id
        WHERE m.is_active AND (:q = '' OR instr(lower(m.sku), lower(:q)) OR instr(lower(m.name), lower(:q)))
    """
    # The column is chosen from the constant allowlist above.
    condition = reason if reason in REASONS else " OR ".join(REASONS)
    args = {"q": query, "today": day()}
    with conn:
        conn.execute("BEGIN")
        result = page(conn, f"SELECT * FROM ({readiness}) WHERE {condition} ORDER BY name COLLATE NOCASE,id",
                      args, number, size)
        counts = conn.execute(
            f"SELECT {', '.join(f'COALESCE(SUM({key}), 0)' for key in REASONS)} FROM ({readiness})", args
        ).fetchone()
    for row in result["items"]:
        row["reasons"] = []
        for key in REASONS:
            head, *tail = key.split("_")
            if row.pop(head + "".join(part.capitalize() for part in tail)):
                row["reasons"].append(key)
    return {**result, "reasonLabels": REASONS, "counts": dict(zip(REASONS, counts))}


def _preview(conn, payload):
    rates = {}
    for row in payload["items"]:
        rates.setdefault(row["sku"], set()).add(row["gstRate"])
    result = []
    for sku, choices in rates.items():
        matches = conn.execute("SELECT id, name, gst_rate, is_active FROM medicines WHERE sku = ? COLLATE NOCASE", (sku,)).fetchall()
        row = {"sku": sku}
        if len(choices) != 1 or len(matches) > 1:
            row["status"] = "ambiguous"
        else:
            rate = next(iter(choices))
            row["gstRate"] = rate
            if not matches or not matches[0]["is_active"]:
                row["status"] = "unmatched"
            else:
                match = matches[0]
                row.update(id=match["id"], name=match["name"], previousRate=match["gst_rate"])
                if match["gst_rate"] == rate:
                    row["status"] = "unchanged"
                elif match["gst_rate"] is not None and not payload["replaceExisting"]:
                    row["status"] = "existing_rate"
                else:
                    row["status"] = "ready"
        result.append(row)
    return result


def _preview_signature(payload, rows):
    return hashlib.sha256(json.dumps([payload, rows], sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def review_rates(payload, user_id, *, preview_id=None):
    serializer = URLSafeTimedSerializer(current_app.secret_key, salt="catalogue-rate-review")
    if preview_id is None:
        conn = get_db_connection()
        with conn:
            conn.execute("BEGIN")
            rows = _preview(conn, payload)
        return {"items": rows, "previewId": serializer.dumps(_preview_signature(payload, rows))}

    try:
        digest = serializer.loads(preview_id, max_age=20 * 60)
    except BadData as error:
        raise DomainConflict("CATALOGUE_REVIEW_STALE", "Review a fresh catalogue preview before applying.") from error
    with transaction() as conn:
        rows = _preview(conn, payload)
        if digest != _preview_signature(payload, rows):
            raise DomainConflict("CATALOGUE_REVIEW_STALE", "Catalogue data changed. Review a fresh preview.")
        changes = [row for row in rows if row["status"] == "ready"]
        for row in changes:
            conn.execute("UPDATE medicines SET gst_rate = ?, updated_at = utc_now() WHERE id = ?",
                         (row["gstRate"], row["id"]))
            conn.execute("""
                INSERT INTO catalogue_rate_reviews (medicine_id, previous_rate, approved_rate, source_reference,
                    effective_date, approved_by, approved_at) VALUES (?, ?, ?, ?, ?, ?, utc_now())
            """, (row["id"], row["previousRate"], row["gstRate"], payload["sourceReference"], payload["effectiveDate"], user_id))
            record_event(conn, user_id, "catalogue.gst_approved", "medicine", row["id"],
                         before={"gstRate": row["previousRate"]},
                         after={"gstRate": row["gstRate"], "effectiveDate": payload["effectiveDate"]})
        return {"applied": len(changes)}
