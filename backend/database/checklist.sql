ALTER TABLE medicines ADD COLUMN catalogue_only INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sale_items ADD COLUMN quantity_mode TEXT NOT NULL DEFAULT 'pack';
ALTER TABLE sale_items ADD COLUMN unit_snapshot TEXT;
UPDATE sale_items SET unit_snapshot = (
    SELECT COALESCE(package_unit, unit) FROM medicines WHERE id = sale_items.medicine_id
);

CREATE TABLE account_verifications (
    id TEXT PRIMARY KEY,
    scope TEXT NOT NULL,
    actor INTEGER NOT NULL,
    email TEXT NOT NULL,
    details_json TEXT NOT NULL,
    code_digest TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    delivered INTEGER NOT NULL DEFAULT 0,
    UNIQUE (scope, actor, email)
);

CREATE TABLE invoice_settlements (
    sale_id INTEGER PRIMARY KEY REFERENCES sales(id),
    amount NUMERIC NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('Cash', 'UPI', 'Card')),
    user_id INTEGER NOT NULL REFERENCES users(id),
    recorded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE TABLE supplier_payments (
    order_id INTEGER PRIMARY KEY REFERENCES purchase_orders(id),
    amount NUMERIC NOT NULL,
    method TEXT NOT NULL CHECK (method IN ('Cash', 'UPI', 'Card')),
    user_id INTEGER NOT NULL REFERENCES users(id),
    recorded_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX sale_items_medicine_sale ON sale_items(medicine_id, sale_id);
CREATE INDEX receipt_items_order_line ON purchase_receipt_items(order_item_id);
