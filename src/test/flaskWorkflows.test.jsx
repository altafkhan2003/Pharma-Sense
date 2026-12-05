import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { MedicineModal } from "../components/app/MedicineModal";
import { OrderModal } from "../components/app/OrderModal";
import { Sales } from "../pages/app/Sales";

vi.mock("../components/auth/Protected", async (importOriginal) => ({
  ...(await importOriginal()),
  useCurrentUser: () => ({ id: 1, role: "owner" }),
}));

const medicine = {
  id: 72,
  sku: "TEST-MED",
  name: "Test medicine",
  brand: "Test brand",
  sellingPrice: 11.25,
  gstRate: 12,
  quantityOnHand: 3,
  status: "in_stock",
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status });
const success = (data) => json({ success: true, data });
const failure = (code, message, status) =>
  json({ success: false, error: { code, message } }, status);
const change = (field, value) => fireEvent.change(field, { target: { value } });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("sends strip and sealed-container stock in the approved units, retaining inputs on 501", async () => {
  const write = vi.fn(async () =>
    failure("DATA_LAYER_PENDING", "Medicine writes pending.", 501),
  );
  vi.stubGlobal("fetch", (url, options) =>
    options.method === "POST"
      ? write(url, options)
      : success({ items: [], total: 0 }),
  );
  render(<MedicineModal close={vi.fn()} />);
  change(screen.getByLabelText("Medicine Name"), medicine.name);
  change(screen.getByLabelText("Opening stock (strips)"), "4");
  change(screen.getByLabelText("Tablets per strip"), "10");
  change(screen.getByLabelText("Expiry Date"), "2099-01-01");
  const priceLabel = "Selling price per pack (₹, GST inclusive)";
  const price = screen.getByRole("spinbutton", { name: priceLabel });
  change(price, "100");
  expect(fireEvent.wheel(price, { deltaY: -100 })).toBe(true);
  expect(price).toHaveValue(100);
  price.focus();
  expect(fireEvent.wheel(price, { deltaY: -100 })).toBe(false);
  expect(price).toHaveValue(101);
  expect(fireEvent.wheel(price, { deltaY: 100 })).toBe(false);
  expect(price).toHaveValue(100);
  fireEvent.keyDown(price, { key: "ArrowUp" });
  expect(price).toHaveValue(101);
  fireEvent.click(
    screen.getByRole("button", { name: `Decrease ${priceLabel} by 1` }),
  );
  expect(price).toHaveValue(100);
  change(price, "11.25");
  expect(price).toBeValid();
  fireEvent.wheel(price, { deltaY: -100 });
  expect(price).toHaveValue(12.25);
  fireEvent.wheel(price, { deltaY: 100 });
  expect(price).toHaveValue(11.25);
  fireEvent.click(
    screen.getByRole("button", { name: `Increase ${priceLabel} by 1` }),
  );
  expect(price).toHaveValue(12.25);
  fireEvent.keyDown(price, { key: "ArrowDown" });
  expect(price).toHaveValue(11.25);
  expect(write).not.toHaveBeenCalled();
  change(screen.getByLabelText("Batch Number"), "B1");
  fireEvent.submit(screen.getByLabelText("Medicine Name").closest("form"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "DATA_LAYER_PENDING · Medicine writes pending.",
  );
  expect(screen.getByLabelText("Medicine Name")).toHaveValue(medicine.name);
  expect(JSON.parse(write.mock.calls[0][1].body)).toMatchObject({
    packageQuantity: 10,
    packageUnit: "strip",
    sellingPrice: 11.25,
    baseUnit: "tablet",
    looseSaleAllowed: false,
    initialBatch: {
      batchNumber: "B1",
      expiryDate: "2099-01-01",
      quantityOnHand: 4,
      stockInBaseUnits: 40,
    },
  });
  change(screen.getByLabelText("Type"), "syrup");
  change(screen.getByLabelText("Quantity (in ml)"), "60");
  fireEvent.submit(screen.getByLabelText("Medicine Name").closest("form"));
  await screen.findByRole("alert");
  expect(JSON.parse(write.mock.calls[1][1].body)).toMatchObject({
    packageQuantity: 1,
    packageUnit: "bottle",
    baseUnit: "bottle",
    description: "60 mL per bottle",
    initialBatch: { quantityOnHand: 4, stockInBaseUnits: 4 },
  });
});

it("submits numeric IDs, an ISO date and explicit purchase cost without updating stock", async () => {
  const fetch = vi.fn(async (url, options) => {
    if (options.method === "POST")
      return failure("CONFLICT", "Order already exists.", 409);
    return success({
      items: [
        url.includes("/suppliers")
          ? { id: 19, name: "Test supplier" }
          : medicine,
      ],
      total: 1,
    });
  });
  vi.stubGlobal("fetch", fetch);
  render(<OrderModal close={vi.fn()} onSaved={vi.fn()} />);
  await screen.findByRole("option", { name: "Test supplier" });
  change(screen.getByLabelText("Supplier"), "19");
  change(screen.getByLabelText("Expected delivery"), "2099-01-01");
  change(
    screen.getByRole("combobox", {
      name: "Search medicines for purchase order",
    }),
    "Test",
  );
  fireEvent.click(
    await screen.findByRole("option", { name: "Add Test medicine" }),
  );
  change(
    screen.getByRole("spinbutton", {
      name: "Purchase cost per pack for Test medicine",
    }),
    "7.45",
  );
  fireEvent.click(screen.getByRole("button", { name: "Create order" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "CONFLICT · Order already exists.",
  );
  expect(
    screen.getByRole("spinbutton", {
      name: "Purchase cost per pack for Test medicine",
    }),
  ).toHaveValue(7.45);
  const writes = fetch.mock.calls.filter(
    ([, options]) => options.method !== "GET",
  );
  expect(writes).toHaveLength(1);
  expect(writes[0][0]).toMatch(/\/api\/orders$/);
  expect(writes[0][1].headers["Idempotency-Key"]).toMatch(/^[a-f0-9]{32}$/);
  expect(JSON.parse(writes[0][1].body)).toEqual({
    supplierId: 19,
    expectedDeliveryDate: "2099-01-01",
    items: [{ medicineId: 72, quantity: 1, unitCost: 7.45 }],
  });
});

it("quotes automatically, confirms before saving, and retries with the original intent", async () => {
  const invoice = {
    id: 43,
    invoiceNumber: "INV-900",
    customerName: "Test customer",
    itemCount: 1,
    totalAmount: 10.45,
    paymentStatus: "paid",
    paymentMethod: "Cash",
  };
  let postCount = 0;
  const quote = {
    quoteId: "server-quote",
    totalAmount: 10.45,
    taxAmount: 0.45,
    lines: [
      {
        medicineId: 72,
        medicineName: "Test medicine",
        batchNumber: "LOT-1",
        quantity: 1,
        unitPrice: 10.45,
        lineTotal: 10.45,
      },
    ],
  };
  const fetch = vi.fn(async (url, options) => {
    if (url.endsWith("/sales/preview")) return success(quote);
    if (options.method === "POST") {
      postCount++;
      if (postCount === 1) throw new Error("Lost response");
      return success(invoice);
    }
    if (url.includes("/sales/catalogue"))
      return success({ items: [medicine], total: 1 });
    return success({
      items: postCount > 1 ? [invoice] : [],
      total: postCount > 1 ? 1 : 0,
    });
  });
  vi.stubGlobal("fetch", fetch);
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: "/", element: <Sales /> }])}
    />,
  );
  expect(
    screen.queryByRole("combobox", { name: "Search medicines for sale" }),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "New Sale" }));
  expect(screen.getByRole("dialog", { name: "New Sale" })).toBeInTheDocument();
  change(screen.getByLabelText("Customer name"), invoice.customerName);
  change(
    screen.getByRole("combobox", { name: "Search medicines for sale" }),
    "Test",
  );
  fireEvent.click(await screen.findByRole("option", { name: /Test medicine/ }));
  expect(await screen.findByText(/LOT-1/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Complete Sale" }));
  expect(
    screen.getByRole("dialog", { name: "Confirm sale" }),
  ).toHaveTextContent("₹10.45");
  expect(postCount).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Back to sale" }));
  expect(postCount).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Complete Sale" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Sale" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The sale outcome is uncertain.",
  );
  expect(screen.getByLabelText("Customer name")).toHaveValue(
    invoice.customerName,
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry Sale" }));
  const link = await screen.findAllByRole("link", { name: "INV-900" });
  expect(link[0]).toHaveAttribute("href", "/sales/43");
  expect(link[0].parentElement).toHaveTextContent("₹10.45 · Paid");
  expect(
    screen.queryByRole("dialog", { name: "New Sale" }),
  ).not.toBeInTheDocument();
  const writes = fetch.mock.calls.filter(
    ([url, options]) => options.method === "POST" && url.endsWith("/api/sales"),
  );
  expect(writes).toHaveLength(2);
  expect(writes[0][1].headers["Idempotency-Key"]).toMatch(/^[a-f0-9]{32}$/);
  expect(writes[1][1].headers["Idempotency-Key"]).toBe(
    writes[0][1].headers["Idempotency-Key"],
  );
  expect(JSON.parse(writes[0][1].body)).toEqual({
    quoteId: quote.quoteId,
    customerName: invoice.customerName,
    customerPhone: "",
    paymentMethod: "Cash",
    items: [{ medicineId: 72, quantity: 1 }],
  });
});

it("removes the selected sale line even when it contains 100 packs", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url) =>
      success(
        url.includes("/sales/catalogue")
          ? { items: [{ ...medicine, quantityOnHand: 105 }], total: 1 }
          : { items: [], total: 0 },
      ),
    ),
  );
  render(
    <RouterProvider
      router={createMemoryRouter([{ path: "/", element: <Sales /> }])}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "New Sale" }));
  change(
    screen.getByRole("combobox", { name: "Search medicines for sale" }),
    "Test",
  );
  fireEvent.click(await screen.findByRole("option", { name: /Test medicine/ }));
  const increase = screen.getByRole("button", {
    name: "Increase Test medicine quantity",
  });
  for (let pack = 1; pack < 100; pack++) fireEvent.click(increase);
  fireEvent.click(screen.getByRole("button", { name: "Remove Test medicine" }));
  expect(
    screen.queryByRole("button", { name: "Remove Test medicine" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Complete Sale" })).toBeDisabled();
});
