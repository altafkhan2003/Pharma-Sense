const KEY = "pharmaSenseOrders";

export const seedOrders = [
  {
    id: "PO-2026-018",
    supplier: "MedPlus Distributors",
    items: 8,
    amount: 18450,
    status: "In transit",
    expected: "16 Sep 2026",
  },
  {
    id: "PO-2026-017",
    supplier: "HealthFirst Pharma",
    items: 5,
    amount: 9260,
    status: "Processing",
    expected: "18 Sep 2026",
  },
  {
    id: "PO-2026-016",
    supplier: "CareWell Agencies",
    items: 12,
    amount: 22340,
    status: "Received",
    expected: "12 Sep 2026",
  },
  {
    id: "PO-2026-015",
    supplier: "MedPlus Distributors",
    items: 3,
    amount: 5710,
    status: "Delayed",
    expected: "10 Sep 2026",
  },
];

export const getOrders = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
};

export function initializeOrders() {
  try {
    if (localStorage.getItem(KEY) === null)
      localStorage.setItem(KEY, JSON.stringify(seedOrders));
  } catch {
    return seedOrders;
  }
  return getOrders();
}

export const saveOrder = (order) =>
  localStorage.setItem(KEY, JSON.stringify([order, ...getOrders()]));

export const nextOrder = () => {
  const numbers = [...getOrders(), ...seedOrders].map((order) =>
    Number(order.id.match(/^PO-2026-(\d+)$/)?.[1] || 0),
  );
  return `PO-2026-${String(Math.max(18, ...numbers) + 1).padStart(3, "0")}`;
};

export function filterOrders(orders, query = "", status = "All") {
  const needle = query.trim().toLowerCase();
  return orders.filter(
    (order) =>
      (status === "All" || order.status === status) &&
      (!needle ||
        [order.id, order.supplier, order.status].some((value) =>
          value.toLowerCase().includes(needle),
        )),
  );
}
