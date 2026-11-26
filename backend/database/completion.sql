ALTER TABLE users ADD COLUMN permissions_json TEXT;
ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;

CREATE TABLE write_operations (
    user_id INTEGER NOT NULL REFERENCES users(id),
    operation_key TEXT NOT NULL,
    operation_type TEXT NOT NULL,
    request_hash TEXT NOT NULL,
    result_json TEXT NOT NULL,
    PRIMARY KEY (user_id, operation_key)
);

CREATE TABLE purchase_receipts (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    performed_by_user_id INTEGER NOT NULL REFERENCES users(id),
    supplier_invoice_number TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE purchase_receipt_items (
    id INTEGER PRIMARY KEY,
    receipt_id INTEGER NOT NULL REFERENCES purchase_receipts(id),
    order_item_id INTEGER NOT NULL REFERENCES purchase_order_items(id),
    batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
    quantity_received INTEGER NOT NULL CHECK (quantity_received > 0),
    purchase_price NUMERIC NOT NULL,
    mrp NUMERIC
);

CREATE INDEX purchase_receipts_order_idx ON purchase_receipts(order_id);
CREATE INDEX purchase_receipt_items_receipt_idx ON purchase_receipt_items(receipt_id);
CREATE INDEX stock_movements_batch_idx ON stock_movements(medicine_batch_id);
