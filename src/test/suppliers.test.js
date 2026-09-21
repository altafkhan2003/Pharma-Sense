import { beforeEach, describe, expect, it } from "vitest";
import {
  filterSuppliers,
  getSuppliers,
  initializeSuppliers,
  saveSupplier,
} from "../services/suppliers";

describe("supplier service", () => {
  beforeEach(() => localStorage.clear());

  it("seeds suppliers only when the key does not yet exist", () => {
    expect(initializeSuppliers()).toHaveLength(4);
    localStorage.setItem("pharmaSenseSuppliers", "[]");
    expect(initializeSuppliers()).toEqual([]);
  });

  it("adds and updates supplier records without losing existing fields", () => {
    initializeSuppliers();
    saveSupplier({
      name: "Nova Med",
      contactPerson: "Dev",
      phone: "123",
      email: "dev@nova.test",
      address: "Pune",
      paymentTerms: "30 days",
      categories: "OTC",
      status: "Active",
    });
    const added = getSuppliers()[0];
    saveSupplier({ ...added, contactPerson: "Dev Kumar" });
    expect(getSuppliers()[0]).toMatchObject({
      contactPerson: "Dev Kumar",
      categories: "OTC",
      status: "Active",
    });
    expect(getSuppliers()).toHaveLength(5);
  });

  it("rejects duplicate supplier names and emails", () => {
    const supplier = initializeSuppliers()[0];
    expect(() =>
      saveSupplier({ ...supplier, id: "SUP-999", email: "new@example.test" }),
    ).toThrow("already exists");
    expect(() =>
      saveSupplier({ ...supplier, id: "SUP-999", name: "New supplier" }),
    ).toThrow("already exists");
  });

  it("filters by searchable supplier fields and pending orders", () => {
    const suppliers = initializeSuppliers();
    const orders = [{ supplier: "MedPlus Distributors", status: "Processing" }];
    expect(filterSuppliers(suppliers, "rohan")).toHaveLength(1);
    expect(filterSuppliers(suppliers, "surgical")).toHaveLength(1);
    expect(
      filterSuppliers(suppliers, "", "Has Pending Order", orders),
    ).toHaveLength(1);
  });
});
