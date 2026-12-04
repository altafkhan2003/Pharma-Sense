"""Read-only checks for the Phase 4 integrity migration."""
CHECKS = {
    "canonicalSku": """
        SELECT m.id FROM medicines m JOIN (
            SELECT lower(trim(sku)) AS key FROM medicines GROUP BY key HAVING COUNT(*) > 1 OR key = ''
        ) invalid ON lower(trim(m.sku)) = invalid.key
    """,
    "canonicalBatch": """
        SELECT b.id FROM medicine_batches b JOIN (
            SELECT medicine_id, lower(trim(batch_number)) AS key FROM medicine_batches
            GROUP BY medicine_id, key HAVING COUNT(*) > 1 OR key = ''
        ) invalid ON b.medicine_id = invalid.medicine_id AND lower(trim(b.batch_number)) = invalid.key
    """,
    "batchStock": """
        SELECT b.id FROM medicine_batches b JOIN medicines m ON m.id = b.medicine_id
        WHERE typeof(b.quantity_on_hand) <> 'integer' OR typeof(b.stock_in_base_units) <> 'integer'
           OR b.stock_in_base_units NOT BETWEEN 0 AND 2147483647 OR b.quantity_on_hand < 0
           OR b.quantity_on_hand <> b.stock_in_base_units / MAX(COALESCE(m.package_quantity, 1), 1)
    """,
    "orderQuantities": """
        SELECT id FROM purchase_order_items
        WHERE typeof(quantity_ordered) <> 'integer' OR typeof(quantity_received) <> 'integer'
           OR quantity_ordered < 1 OR quantity_received NOT BETWEEN 0 AND quantity_ordered
    """,
}
RECEIPT_CHECKS = {
    "receiptLinks": """
        SELECT i.id FROM purchase_receipt_items i JOIN purchase_receipts r ON r.id = i.receipt_id
        JOIN purchase_order_items o ON o.id = i.order_item_id JOIN medicine_batches b ON b.id = i.batch_id
        WHERE o.purchase_order_id <> r.order_id OR b.medicine_id <> o.medicine_id
           OR typeof(i.quantity_received) <> 'integer' OR i.quantity_received < 1
    """,
    "receiptOvercount": """
        SELECT o.id FROM purchase_order_items o JOIN purchase_receipt_items i ON i.order_item_id = o.id
        GROUP BY o.id HAVING SUM(i.quantity_received) > o.quantity_received
    """,
}
ADVISORIES = {
    "stockMovementVariance": """
        SELECT b.id FROM medicine_batches b
        LEFT JOIN stock_movements s ON s.medicine_batch_id = b.id
        GROUP BY b.id HAVING b.stock_in_base_units <> COALESCE(SUM(s.quantity_change), 0)
    """,
}
RECEIPT_ADVISORIES = {
    "undocumentedReceivedPacks": """
        SELECT o.id FROM purchase_order_items o LEFT JOIN purchase_receipt_items i ON i.order_item_id = o.id
        GROUP BY o.id HAVING o.quantity_received > COALESCE(SUM(i.quantity_received), 0)
    """,
}


def summarize(conn, queries):
    return {
        key: {
            "count": conn.execute(f"SELECT COUNT(*) FROM ({sql})").fetchone()[0],
            "sampleIds": [row[0] for row in conn.execute(f"SELECT id FROM ({sql}) ORDER BY id LIMIT 25")],
        }
        for key, sql in queries.items()
    }


def integrity_preflight(conn, version, *, advisories=True):
    checks = {**CHECKS, **(RECEIPT_CHECKS if version >= 1 else {})}
    findings = summarize(conn, checks)
    foreign_keys = list(conn.execute("PRAGMA foreign_key_check"))
    findings["foreignKeys"] = {"count": len(foreign_keys), "sampleRows": [list(row) for row in foreign_keys[:25]]}
    notes = {**ADVISORIES, **(RECEIPT_ADVISORIES if version >= 1 else {})}
    return {"blocking": findings, "advisories": summarize(conn, notes) if advisories else {}}
