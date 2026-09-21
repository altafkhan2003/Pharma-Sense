const KEY = "pharmaSenseSales";
export const getSales = () => JSON.parse(localStorage.getItem(KEY) || "[]");
export const saveSale = (sale) =>
  localStorage.setItem(KEY, JSON.stringify([sale, ...getSales()]));
export const saleTotals = (cart) => {
  const subtotal = cart.reduce((sum, x) => sum + x.price * x.quantity, 0);
  const tax = Math.round(subtotal * 0.05);
  return { subtotal, tax, total: subtotal + tax };
};
export const nextInvoice = () =>
  `INV-2026-${String(43 + getSales().length).padStart(3, "0")}`;
