CREATE TABLE lot_price_approvals (
    id INTEGER PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES medicine_batches(id),
    printed_mrp NUMERIC NOT NULL,
    current_price_limit NUMERIC,
    pack_quantity INTEGER NOT NULL,
    pack_unit TEXT NOT NULL,
    base_unit TEXT,
    source_reference TEXT NOT NULL,
    approved_by INTEGER NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX lot_prices_batch ON lot_price_approvals(batch_id, id);
ALTER TABLE sale_items ADD COLUMN lot_price_approval_id INTEGER REFERENCES lot_price_approvals(id);
ALTER TABLE sale_items ADD COLUMN unit_price_ceiling NUMERIC;

CREATE TABLE order_payable_approvals (
    id INTEGER PRIMARY KEY,
    order_id INTEGER NOT NULL REFERENCES purchase_orders(id),
    amount NUMERIC NOT NULL CHECK (amount >= 0),
    received_amount NUMERIC,
    basis TEXT NOT NULL CHECK (basis IN ('receipts', 'invoice')),
    source_reference TEXT NOT NULL,
    approved_by INTEGER NOT NULL REFERENCES users(id),
    approved_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX purchase_lines_medicine ON purchase_order_items(medicine_id);

CREATE INDEX payable_approvals_order ON order_payable_approvals(order_id, id);

CREATE VIEW order_finance AS
SELECT o.id, approval.id AS payable_approval_id, approval.amount AS payable_amount,
       approval.basis AS payable_basis, approval.source_reference AS payable_source_reference,
       approval.approved_by AS payable_approved_by, approval.approved_at AS payable_approved_at,
       (SELECT ROUND(SUM(ROUND(line.quantity_received * line.purchase_price, 2)), 2)
        FROM purchase_receipts receipt JOIN purchase_receipt_items line ON line.receipt_id = receipt.id
        WHERE receipt.order_id = o.id) AS received_amount,
       ROUND(approval.amount - o.amount_paid, 2) AS payable_balance
FROM purchase_orders o
LEFT JOIN order_payable_approvals approval ON approval.id = (
    SELECT id FROM order_payable_approvals WHERE order_id = o.id ORDER BY id DESC LIMIT 1
);
