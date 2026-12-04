const KEY = "pharmaSenseSuppliers";

export const seedSuppliers = [
  {
    id: "SUP-001",
    name: "MedPlus Distributors",
    contactPerson: "Rohan Mehta",
    phone: "+91 98765 43210",
    email: "orders@medplusdistributors.in",
    address: "Andheri East, Mumbai, Maharashtra",
    paymentTerms: "30 days",
    categories: "Tablets, Syrups, OTC",
    gstin: "27AABCM1234A1Z5",
    lastOrderDate: "14 Sep 2026",
    outstandingAmount: 18450,
    status: "Active",
    followUp: true,
    monthlyOrderValue: 42800,
  },
  {
    id: "SUP-002",
    name: "HealthFirst Pharma",
    contactPerson: "Priya Shah",
    phone: "+91 98201 77321",
    email: "priya@healthfirstpharma.in",
    address: "Vashi, Navi Mumbai, Maharashtra",
    paymentTerms: "45 days",
    categories: "Antibiotics, Injectables, Vitamins",
    gstin: "27AABCH9281P1Z8",
    lastOrderDate: "12 Sep 2026",
    outstandingAmount: 9260,
    status: "Active",
    followUp: false,
    monthlyOrderValue: 31500,
  },
  {
    id: "SUP-003",
    name: "CareWell Agencies",
    contactPerson: "Anita Nair",
    phone: "+91 98921 65432",
    email: "anita@carewellagencies.in",
    address: "Pune Camp, Pune, Maharashtra",
    paymentTerms: "30 days",
    categories: "Surgical, First Aid, Personal Care",
    gstin: "27AABCC5549R1Z2",
    lastOrderDate: "8 Sep 2026",
    outstandingAmount: 0,
    status: "Active",
    followUp: false,
    monthlyOrderValue: 27600,
  },
  {
    id: "SUP-004",
    name: "Wellness Drug House",
    contactPerson: "Karan Patel",
    phone: "+91 97654 12209",
    email: "sales@wellnessdrughouse.in",
    address: "Bandra West, Mumbai, Maharashtra",
    paymentTerms: "15 days",
    categories: "Dermatology, Baby Care, Wellness",
    gstin: "27AABCW7603B1Z9",
    lastOrderDate: "2 Sep 2026",
    outstandingAmount: 6420,
    status: "Inactive",
    followUp: true,
    monthlyOrderValue: 12400,
  },
];

export function getSuppliers() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || "[]");
  } catch {
    return [];
  }
}

export function initializeSuppliers() {
  try {
    if (localStorage.getItem(KEY) === null)
      localStorage.setItem(KEY, JSON.stringify(seedSuppliers));
  } catch {
    return seedSuppliers;
  }
  return getSuppliers();
}

export function supplierDuplicate(suppliers, candidate, exceptId) {
  const name = candidate.name.trim().toLowerCase();
  const email = candidate.email.trim().toLowerCase();
  return suppliers.some(
    (supplier) =>
      supplier.id !== exceptId &&
      (supplier.name.trim().toLowerCase() === name ||
        supplier.email.trim().toLowerCase() === email),
  );
}

export function saveSupplier(supplier) {
  const suppliers = getSuppliers();
  if (supplierDuplicate(suppliers, supplier, supplier.id)) {
    throw new Error("A supplier with this name or email already exists.");
  }
  const exists = suppliers.some((item) => item.id === supplier.id);
  const next = exists
    ? suppliers.map((item) => (item.id === supplier.id ? supplier : item))
    : [
        {
          ...supplier,
          id: `SUP-${String(suppliers.length + 1).padStart(3, "0")}`,
        },
        ...suppliers,
      ];
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function filterSuppliers(
  suppliers,
  query = "",
  filter = "All",
  orders = [],
) {
  const needle = query.trim().toLowerCase();
  return suppliers.filter((supplier) => {
    const hasPendingOrder = orders.some(
      (order) =>
        order.supplier === supplier.name &&
        ["Processing", "In transit", "Delayed"].includes(order.status),
    );
    const matchesFilter =
      filter === "All" ||
      supplier.status === filter ||
      (filter === "Has Pending Order" && hasPendingOrder);
    return (
      matchesFilter &&
      (!needle ||
        [
          supplier.name,
          supplier.contactPerson,
          supplier.email,
          supplier.phone,
          supplier.categories,
        ].some((value) => value.toLowerCase().includes(needle)))
    );
  });
}

export function supplierSummary(suppliers, orders = []) {
  const pending = orders.filter((order) =>
    ["Processing", "In transit", "Delayed"].includes(order.status),
  );
  return {
    total: suppliers.length,
    active: suppliers.filter((supplier) => supplier.status === "Active").length,
    pending: pending.length,
    payable: suppliers.reduce(
      (total, supplier) => total + (supplier.outstandingAmount || 0),
      0,
    ),
  };
}
