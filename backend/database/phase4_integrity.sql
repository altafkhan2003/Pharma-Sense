CREATE UNIQUE INDEX medicines_canonical_sku ON medicines(lower(trim(sku)));
CREATE UNIQUE INDEX medicine_batches_canonical_lot ON medicine_batches(medicine_id, lower(trim(batch_number)));

CREATE TRIGGER batch_stock_insert BEFORE INSERT ON medicine_batches
WHEN trim(NEW.batch_number) = '' OR typeof(NEW.quantity_on_hand) <> 'integer'
    OR typeof(NEW.stock_in_base_units) <> 'integer' OR NEW.stock_in_base_units NOT BETWEEN 0 AND 2147483647
    OR NEW.quantity_on_hand < 0 OR NEW.quantity_on_hand <> NEW.stock_in_base_units /
        (SELECT MAX(COALESCE(package_quantity, 1), 1) FROM medicines WHERE id = NEW.medicine_id)
BEGIN
    SELECT RAISE(ABORT, 'Invalid batch identity or pack and base-unit quantities');
END;

CREATE TRIGGER batch_stock_update BEFORE UPDATE OF batch_number, medicine_id, quantity_on_hand, stock_in_base_units ON medicine_batches
WHEN trim(NEW.batch_number) = '' OR typeof(NEW.quantity_on_hand) <> 'integer'
    OR typeof(NEW.stock_in_base_units) <> 'integer' OR NEW.stock_in_base_units NOT BETWEEN 0 AND 2147483647
    OR NEW.quantity_on_hand < 0 OR NEW.quantity_on_hand <> NEW.stock_in_base_units /
        (SELECT MAX(COALESCE(package_quantity, 1), 1) FROM medicines WHERE id = NEW.medicine_id)
    OR (NEW.medicine_id <> OLD.medicine_id AND (EXISTS (
        SELECT 1 FROM purchase_receipt_items WHERE batch_id = OLD.id
    ) OR EXISTS (SELECT 1 FROM sale_items WHERE medicine_batch_id = OLD.id)))
BEGIN
    SELECT RAISE(ABORT, 'Invalid batch identity or pack and base-unit quantities');
END;

CREATE TRIGGER medicine_sku_insert BEFORE INSERT ON medicines WHEN trim(NEW.sku) = ''
BEGIN
    SELECT RAISE(ABORT, 'SKU is required');
END;

CREATE TRIGGER medicine_sku_update BEFORE UPDATE OF sku ON medicines WHEN trim(NEW.sku) = ''
BEGIN
    SELECT RAISE(ABORT, 'SKU is required');
END;

CREATE TRIGGER medicine_recorded_pack BEFORE UPDATE OF package_quantity, package_unit, base_unit ON medicines
WHEN (NEW.package_quantity IS NOT OLD.package_quantity OR NEW.package_unit IS NOT OLD.package_unit
    OR NEW.base_unit IS NOT OLD.base_unit) AND EXISTS (
        SELECT 1 FROM medicine_batches b WHERE b.medicine_id = OLD.id AND
            (b.stock_in_base_units > 0 OR EXISTS (
                SELECT 1 FROM stock_movements WHERE medicine_batch_id = b.id
            ))
    )
BEGIN
    SELECT RAISE(ABORT, 'Package units cannot change once stock has been recorded');
END;

CREATE TRIGGER order_quantity_insert BEFORE INSERT ON purchase_order_items
WHEN typeof(NEW.quantity_ordered) <> 'integer' OR typeof(NEW.quantity_received) <> 'integer'
    OR NEW.quantity_ordered < 1 OR NEW.quantity_received NOT BETWEEN 0 AND NEW.quantity_ordered
BEGIN
    SELECT RAISE(ABORT, 'Invalid purchase order quantities');
END;

CREATE TRIGGER order_quantity_update BEFORE UPDATE OF purchase_order_id, medicine_id, quantity_ordered, quantity_received ON purchase_order_items
WHEN typeof(NEW.quantity_ordered) <> 'integer' OR typeof(NEW.quantity_received) <> 'integer'
    OR NEW.quantity_ordered < 1 OR NEW.quantity_received NOT BETWEEN 0 AND NEW.quantity_ordered
    OR NEW.quantity_received < COALESCE((
        SELECT SUM(quantity_received) FROM purchase_receipt_items WHERE order_item_id = OLD.id
    ), 0)
    OR ((NEW.purchase_order_id <> OLD.purchase_order_id OR NEW.medicine_id <> OLD.medicine_id)
        AND EXISTS (SELECT 1 FROM purchase_receipt_items WHERE order_item_id = OLD.id))
BEGIN
    SELECT RAISE(ABORT, 'Invalid purchase order quantities or documented receipt history');
END;

CREATE TRIGGER receipt_line_insert BEFORE INSERT ON purchase_receipt_items
WHEN typeof(NEW.quantity_received) <> 'integer' OR NEW.quantity_received < 1
    OR NOT EXISTS (
        SELECT 1 FROM purchase_order_items o JOIN purchase_receipts r ON r.order_id = o.purchase_order_id
        JOIN medicine_batches b ON b.medicine_id = o.medicine_id
        WHERE o.id = NEW.order_item_id AND r.id = NEW.receipt_id AND b.id = NEW.batch_id
        AND o.quantity_received >= NEW.quantity_received + COALESCE((
            SELECT SUM(quantity_received) FROM purchase_receipt_items WHERE order_item_id = o.id
        ), 0)
    )
BEGIN
    SELECT RAISE(ABORT, 'Receipt line does not reconcile to the order and batch');
END;

CREATE TRIGGER receipt_line_update BEFORE UPDATE OF receipt_id, order_item_id, batch_id, quantity_received ON purchase_receipt_items
WHEN typeof(NEW.quantity_received) <> 'integer' OR NEW.quantity_received < 1
    OR NOT EXISTS (
        SELECT 1 FROM purchase_order_items o JOIN purchase_receipts r ON r.order_id = o.purchase_order_id
        JOIN medicine_batches b ON b.medicine_id = o.medicine_id
        WHERE o.id = NEW.order_item_id AND r.id = NEW.receipt_id AND b.id = NEW.batch_id
        AND o.quantity_received >= NEW.quantity_received + COALESCE((
            SELECT SUM(quantity_received) FROM purchase_receipt_items
            WHERE order_item_id = o.id AND id <> OLD.id
        ), 0)
    )
BEGIN
    SELECT RAISE(ABORT, 'Receipt line does not reconcile to the order and batch');
END;

CREATE TRIGGER receipt_order_update BEFORE UPDATE OF order_id ON purchase_receipts
WHEN NEW.order_id <> OLD.order_id AND EXISTS (
    SELECT 1 FROM purchase_receipt_items WHERE receipt_id = OLD.id
)
BEGIN
    SELECT RAISE(ABORT, 'A documented receipt cannot change purchase order');
END;
