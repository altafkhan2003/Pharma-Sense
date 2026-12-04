CREATE INDEX sales_business_date ON sales(date(sale_date));
CREATE INDEX sale_items_sale ON sale_items(sale_id);
CREATE INDEX purchase_order_items_order ON purchase_order_items(purchase_order_id);
CREATE INDEX medicine_batches_fefo ON medicine_batches(medicine_id, expiry_date)
    WHERE stock_in_base_units > 0;
