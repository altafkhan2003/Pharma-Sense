import { afterEach, expect, it, vi } from "vitest";
import {
  clearSaleDraft,
  discardSaleDraftsOnLogout,
  readSaleDraft,
  saleDraftLifetime,
  saveSaleDraft,
} from "../services/saleDraft";

const cashier = { id: 1, storeId: "fixture-store" };

afterEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  vi.restoreAllMocks();
});

it("restores a cart only for its store and cashier and never persists contact details", () => {
  const draft = {
    key: "one-intended-sale",
    expiresAt: Date.now() + saleDraftLifetime,
    pending: true,
    payment: "Credit",
    customerName: "Fixture customer",
    customerPhone: "5550000123",
    cart: [
      { id: 72, name: "Fixture medicine", quantity: 2, quantityMode: "pack" },
    ],
  };
  expect(saveSaleDraft(cashier, draft)).toBe(true);
  expect(readSaleDraft(cashier)).toMatchObject({
    key: draft.key,
    pending: true,
    payment: "Credit",
    cart: draft.cart,
  });
  expect(readSaleDraft({ ...cashier, id: 2 })).toBeNull();
  expect(readSaleDraft({ ...cashier, storeId: "another-store" })).toBeNull();
  expect(JSON.stringify(sessionStorage)).not.toMatch(
    /Fixture customer|5550000123/,
  );
  clearSaleDraft(cashier, "another-key");
  expect(readSaleDraft(cashier)?.key).toBe(draft.key);
  discardSaleDraftsOnLogout();
  expect(readSaleDraft(cashier)).toBeNull();
});

it("expires cart data but preserves the key needed to reconcile an uncertain write", () => {
  const clock = vi.spyOn(Date, "now").mockReturnValue(0);
  const pending = {
    key: "pending-sale-key",
    expiresAt: saleDraftLifetime,
    pending: true,
    cart: [{ id: 72, name: "Fixture medicine", quantity: 2 }],
  };
  saveSaleDraft(cashier, pending);
  saveSaleDraft({ ...cashier, id: 2 }, { ...pending, pending: false });
  clock.mockReturnValue(saleDraftLifetime);
  expect(readSaleDraft(cashier)).toEqual({ key: pending.key, pending: true });
  expect(readSaleDraft({ ...cashier, id: 2 })).toBeNull();
  expect(JSON.stringify(sessionStorage)).not.toMatch(/Fixture medicine/);
});
