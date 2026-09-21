import { describe, expect, it } from "vitest";
import { filterExpiry, expiryAlerts } from "../services/expiry";
import { filterInventory, initializeInventory } from "../services/inventory";
import { saleTotals, saveSale, getSales } from "../services/sales";
import { filterOrders, initializeOrders } from "../services/orders";
describe("local demo services", () => {
  it("initializes the local inventory once and filters it", () => {
    const items = initializeInventory();
    expect(items).toHaveLength(8);
    expect(filterInventory(items, "crocin")).toHaveLength(1);
    expect(filterInventory(items, "", "Low Stock")[0].name).toBe(
      "Ibuprofen 400mg",
    );
  });
  it("filters expiry alerts", () => {
    expect(filterExpiry(expiryAlerts, "amoxil", "week")).toHaveLength(1);
    expect(filterExpiry(expiryAlerts, "", "expired")[0].days).toBeLessThan(0);
  });
  it("calculates and locally saves a completed sale", () => {
    const cart = [{ price: 100, quantity: 2 }];
    expect(saleTotals(cart)).toEqual({ subtotal: 200, tax: 10, total: 210 });
    saveSale({ id: "INV-TEST", total: 210, status: "Paid" });
    expect(getSales()[0].id).toBe("INV-TEST");
  });
  it("initializes purchase orders and filters them by supplier or status", () => {
    const orders = initializeOrders();
    expect(orders).toHaveLength(4);
    expect(filterOrders(orders, "medplus")).toHaveLength(2);
    expect(filterOrders(orders, "", "Delayed")).toHaveLength(1);
  });
});
