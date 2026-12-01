-- Reference schema from the supplied populated database.
-- Do not execute this script over pharmasense_updated.db.
PRAGMA foreign_keys = ON;

CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    phone TEXT,
    role TEXT NOT NULL CHECK (role IN ('owner', 'staff')),
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT DEFAULT (datetime('now', 'localtime'))
, created_by_user_id INTEGER, updated_at TEXT, last_login_at TEXT);

CREATE TABLE suppliers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    supplier_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    contact_person TEXT,
    phone TEXT,
    email TEXT,
    address TEXT,
    payment_terms TEXT,
    categories TEXT,
    gstin TEXT,
    status TEXT NOT NULL DEFAULT 'active',
    follow_up_required INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT
);

CREATE TABLE "medicines" (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    brand TEXT,                                   -- was NOT NULL
    category TEXT,                                -- was NOT NULL
    dosage_form TEXT,
    package_quantity INTEGER,
    unit TEXT NOT NULL,
    hsn_code TEXT,
    gst_rate NUMERIC(5,2),
    selling_price NUMERIC(12,2) NOT NULL,
    minimum_stock INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT,
    package_unit TEXT,
    base_unit TEXT,
    loose_sale_allowed INTEGER NOT NULL DEFAULT 0,
    unit_selling_price REAL
);

CREATE TABLE purchase_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT NOT NULL UNIQUE,
    supplier_id INTEGER NOT NULL,
    order_date TEXT NOT NULL,
    expected_delivery_date TEXT,
    status TEXT NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL,
    amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
    supplier_invoice_number TEXT,
    notes TEXT,
    created_by_user_id INTEGER,
    received_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT,

    FOREIGN KEY (supplier_id) REFERENCES suppliers(id),
    FOREIGN KEY (created_by_user_id) REFERENCES users(id)
);

CREATE TABLE purchase_order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    purchase_order_id INTEGER NOT NULL,
    medicine_id INTEGER NOT NULL,
    quantity_ordered INTEGER NOT NULL,
    quantity_received INTEGER NOT NULL DEFAULT 0,
    unit_cost NUMERIC(12,2) NOT NULL,
    tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12,2) NOT NULL,

    FOREIGN KEY (purchase_order_id)
        REFERENCES purchase_orders(id),

    FOREIGN KEY (medicine_id)
        REFERENCES medicines(id)
);

CREATE TABLE "medicine_batches" (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    medicine_id INTEGER NOT NULL,
    batch_number TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    quantity_on_hand INTEGER NOT NULL DEFAULT 0,
    purchase_price NUMERIC(12,2),                 -- was NOT NULL
    mrp NUMERIC(12,2),
    supplier_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    updated_at TEXT,
    purchase_price_per_pack REAL,
    stock_in_base_units INTEGER NOT NULL DEFAULT 0,

    FOREIGN KEY (medicine_id)
        REFERENCES medicines(id),

    FOREIGN KEY (supplier_id)
        REFERENCES suppliers(id),

    UNIQUE (medicine_id, batch_number, expiry_date)
);

CREATE TABLE sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT NOT NULL UNIQUE,
    sale_date TEXT NOT NULL,
    customer_name TEXT DEFAULT 'Walk-in customer',
    customer_phone TEXT,
    payment_method TEXT NOT NULL,
    payment_status TEXT NOT NULL,
    subtotal NUMERIC(12,2) NOT NULL,
    tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL,
    amount_paid NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_by_user_id INTEGER NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),

    FOREIGN KEY (created_by_user_id)
        REFERENCES users(id)
);

CREATE TABLE sale_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id INTEGER NOT NULL,
    medicine_id INTEGER NOT NULL,
    medicine_batch_id INTEGER NOT NULL,
    medicine_name_snapshot TEXT NOT NULL,
    sku_snapshot TEXT,
    batch_number_snapshot TEXT NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price NUMERIC(12,2) NOT NULL,
    tax_rate NUMERIC(5,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12,2) NOT NULL,

    FOREIGN KEY (sale_id) REFERENCES sales(id),
    FOREIGN KEY (medicine_id) REFERENCES medicines(id),
    FOREIGN KEY (medicine_batch_id) REFERENCES medicine_batches(id)
);

CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    medicine_batch_id INTEGER NOT NULL,
    movement_type TEXT NOT NULL,
    quantity_change INTEGER NOT NULL,
    reference_type TEXT,
    reference_id INTEGER,
    reason TEXT,
    performed_by_user_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),

    FOREIGN KEY (medicine_batch_id)
        REFERENCES medicine_batches(id),

    FOREIGN KEY (performed_by_user_id)
        REFERENCES users(id)
);

CREATE TABLE store_settings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    store_name TEXT NOT NULL,
    owner_name TEXT,
    license_number TEXT,
    gstin TEXT,
    address TEXT,
    phone TEXT,
    email TEXT,
    invoice_prefix TEXT NOT NULL DEFAULT 'INV',
    logo_path TEXT,
    updated_at TEXT
);
