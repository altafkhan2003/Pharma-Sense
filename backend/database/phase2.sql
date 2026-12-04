CREATE TABLE catalogue_rate_reviews (
    id INTEGER PRIMARY KEY,
    medicine_id INTEGER NOT NULL REFERENCES medicines(id),
    previous_rate NUMERIC,
    approved_rate NUMERIC NOT NULL CHECK (approved_rate BETWEEN 0 AND 100),
    source_reference TEXT NOT NULL,
    effective_date TEXT NOT NULL,
    approved_by INTEGER NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE invoice_profiles (
    id INTEGER PRIMARY KEY,
    document_type TEXT NOT NULL CHECK (document_type IN ('receipt', 'gst_local')),
    seller_name TEXT NOT NULL,
    address TEXT NOT NULL,
    gstin TEXT,
    license_number TEXT,
    phone TEXT,
    state_name TEXT,
    local_tax_label TEXT,
    source_reference TEXT NOT NULL,
    approved_by INTEGER NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE sales ADD COLUMN document_type TEXT;
ALTER TABLE sales ADD COLUMN invoice_profile_id INTEGER REFERENCES invoice_profiles(id);
ALTER TABLE sales ADD COLUMN issued_amount_paid NUMERIC;
ALTER TABLE sale_items ADD COLUMN hsn_snapshot TEXT;
ALTER TABLE sale_items ADD COLUMN expiry_snapshot TEXT;
ALTER TABLE sale_items ADD COLUMN pack_quantity_snapshot INTEGER;
ALTER TABLE sale_items ADD COLUMN pack_unit_snapshot TEXT;
ALTER TABLE sale_items ADD COLUMN base_unit_snapshot TEXT;
ALTER TABLE sale_items ADD COLUMN cgst_amount NUMERIC;
ALTER TABLE sale_items ADD COLUMN local_tax_amount NUMERIC;

CREATE TABLE purchase_short_closures (
    order_id INTEGER PRIMARY KEY REFERENCES purchase_orders(id),
    reason TEXT NOT NULL,
    closed_by INTEGER NOT NULL REFERENCES users(id),
    closed_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

ALTER TABLE purchase_receipt_items ADD COLUMN cost_source TEXT;
ALTER TABLE purchase_order_items ADD COLUMN pack_quantity_snapshot INTEGER;
ALTER TABLE purchase_order_items ADD COLUMN pack_unit_snapshot TEXT;
ALTER TABLE purchase_order_items ADD COLUMN base_unit_snapshot TEXT;
