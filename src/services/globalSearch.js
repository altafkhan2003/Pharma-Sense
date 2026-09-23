import { initializeInventory } from "./inventory";
import { getInvoiceHistory } from "./sales";

export function searchRecords(
  query,
  medicines = initializeInventory(),
  invoices = getInvoiceHistory(),
) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const results = [
    ...medicines
      .filter((medicine) =>
        [medicine.name, medicine.brand, medicine.sku].some((value) =>
          value.toLowerCase().includes(needle),
        ),
      )
      .map((medicine) => ({
        type: "medicine",
        id: medicine.id,
        title: medicine.name,
        subtitle: `${medicine.brand} · ${medicine.sku}`,
      })),
    ...invoices
      .filter((invoice) =>
        [invoice.id, invoice.customer, invoice.payment, invoice.status].some(
          (value) => value.toLowerCase().includes(needle),
        ),
      )
      .map((invoice) => ({
        type: "invoice",
        id: invoice.id,
        title: invoice.customer,
        subtitle: `${invoice.id} · ${invoice.status}`,
      })),
  ];
  return results.sort((a, b) => a.title.localeCompare(b.title));
}
