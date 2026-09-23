const KEY = "pharmaSenseSales";
export const getSales = () => JSON.parse(localStorage.getItem(KEY) || "[]");
export const demoInvoices = [
  {
    id: "INV-2026-042",
    customer: "Aarav Shah",
    items: 3,
    payment: "UPI",
    total: 1248,
    status: "Paid",
  },
  {
    id: "INV-2026-041",
    customer: "Walk-in customer",
    items: 2,
    payment: "Cash",
    total: 436,
    status: "Paid",
  },
];
export const weeklySales = [
  { day: "Mon", amount: 18400 },
  { day: "Tue", amount: 22150 },
  { day: "Wed", amount: 19820 },
  { day: "Thu", amount: 26700 },
  { day: "Fri", amount: 23950 },
  { day: "Sat", amount: 31240 },
  { day: "Sun", amount: 24680 },
];
export function getWeeklySales() {
  const localSales = getSales().reduce((total, sale) => total + sale.total, 0);
  return weeklySales.map((sale, index) =>
    index === weeklySales.length - 1
      ? { ...sale, amount: sale.amount + localSales }
      : sale,
  );
}
export const getInvoiceHistory = () => [
  ...getSales(),
  ...demoInvoices.filter(
    (invoice) => !getSales().some((sale) => sale.id === invoice.id),
  ),
];
export const saveSale = (sale) =>
  localStorage.setItem(KEY, JSON.stringify([sale, ...getSales()]));
export const saleTotals = (cart) => {
  const subtotal = cart.reduce((sum, x) => sum + x.price * x.quantity, 0);
  const tax = Math.round(subtotal * 0.05);
  return { subtotal, tax, total: subtotal + tax };
};
export const nextInvoice = () =>
  `INV-2026-${String(43 + getSales().length).padStart(3, "0")}`;
