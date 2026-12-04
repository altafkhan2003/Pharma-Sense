import { describe, expect, it } from "vitest";
import { filterExpiry, expiryAlerts, inventoryExpiry } from "./fixtures/expiry";
import { toCsv } from "../services/export";
import { generateSku } from "../services/inventory";
import {
  filterInventory,
  initializeInventory,
  inventoryStatus,
} from "./fixtures/inventory";
import {
  getSales,
  getWeeklySales,
  saleTotals,
  saveSale,
} from "./fixtures/sales";
import { filterOrders, initializeOrders, nextOrder } from "./fixtures/orders";
describe("local demo services", () => {
  it("initializes the local inventory once and filters it", () => {
    const items = initializeInventory();
    expect(items).toHaveLength(8);
    expect(filterInventory(items, "crocin")).toHaveLength(1);
    expect(
      inventoryStatus(
        items.find((item) => item.name === "Ibuprofen 400mg"),
        new Date("2026-09-30"),
      ),
    ).toBe("Expired");
    expect(
      filterInventory(items, "", "Expired").some(
        (item) => item.name === "Ibuprofen 400mg",
      ),
    ).toBe(true);
  });
  it("generates an editable SKU from medicine name, brand, and stock", () => {
    expect(generateSku("Paracetamol 500mg", "Crocin", 1250)).toBe(
      "PAR-CRO-1250",
    );
    expect(generateSku("", "", "")).toBe("MED-GEN-0");
  });
  it("filters expiry alerts", () => {
    expect(filterExpiry(expiryAlerts, "amoxil", "week")).toHaveLength(1);
    expect(filterExpiry(expiryAlerts, "", "expired")[0].days).toBeLessThan(0);
  });
  it("calculates expiry from inventory dates and preserves an empty inventory", () => {
    const items = initializeInventory();
    expect(
      inventoryExpiry(items, new Date("2026-09-30")).find(
        (x) => x.name === "Ibuprofen 400mg",
      ).state,
    ).toBe("expired");
    localStorage.setItem("pharmaSenseInventory", "[]");
    expect(initializeInventory()).toEqual([]);
  });
  it("escapes report values as CSV", () => {
    expect(
      toCsv(
        ["Name", "Note"],
        [
          ["Acme, Inc.", 'Said "yes"'],
          ["=SUM(1,2)", "safe"],
        ],
      ),
    ).toContain('"\'=SUM(1,2)"');
  });
  it("calculates and locally saves a completed sale", () => {
    const cart = [{ price: 100, quantity: 2 }];
    expect(saleTotals(cart)).toEqual({ subtotal: 200, tax: 10, total: 210 });
    saveSale({ id: "INV-TEST", total: 210, status: "Paid" });
    expect(getSales()[0].id).toBe("INV-TEST");
  });
  it("keeps sample chart data separate from local sales", () => {
    const baseline = getWeeklySales().at(-1).amount;
    saveSale({ id: "INV-CHART", total: 500, status: "Paid" });
    expect(getWeeklySales()).toHaveLength(7);
    expect(getWeeklySales().at(-1).amount).toBe(baseline);
  });
  it("initializes purchase orders and filters them by supplier or status", () => {
    const orders = initializeOrders();
    expect(orders).toHaveLength(4);
    expect(filterOrders(orders, "medplus")).toHaveLength(2);
    expect(filterOrders(orders, "", "Delayed")).toHaveLength(1);
    expect(nextOrder()).toBe("PO-2026-019");
  });
});
