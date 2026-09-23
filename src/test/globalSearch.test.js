import { beforeEach, describe, expect, it } from "vitest";
import { searchRecords } from "../services/globalSearch";

describe("global search", () => {
  beforeEach(() => localStorage.clear());
  it("searches medicines and invoices in alphabetical order", () => {
    const results = searchRecords("a");
    expect(results.map((result) => result.title)).toEqual(
      [...results.map((result) => result.title)].sort((a, b) =>
        a.localeCompare(b),
      ),
    );
    expect(results.some((result) => result.type === "medicine")).toBe(true);
    expect(results.some((result) => result.type === "invoice")).toBe(true);
  });
  it("returns no results for a non-matching query", () => {
    expect(searchRecords("not-a-record")).toEqual([]);
  });
  it("finds invoices by customer name and presents that name in the result", () => {
    expect(searchRecords("aarav")).toContainEqual({
      type: "invoice",
      id: "INV-2026-042",
      title: "Aarav Shah",
      subtitle: "INV-2026-042 · Paid",
    });
  });
});
