const KEY = "pharmaSenseInventory";
export const seedInventory = [
  [
    "Paracetamol 500mg",
    "PCM-500-24",
    "Crocin",
    "Pain Relief",
    1250,
    100,
    "Tablet",
    "2026-11-01",
    "In Stock",
    2.5,
    "PCM-2408",
  ],
  [
    "Amoxicillin 500mg",
    "AMX-500-24",
    "Amoxil",
    "Antibiotic",
    985,
    50,
    "Capsule",
    "2026-02-01",
    "In Stock",
    8,
    "AMX-2411",
  ],
  [
    "Cetirizine 10mg",
    "CTZ-010-25",
    "Zyrtec",
    "Anti-Allergy",
    780,
    60,
    "Tablet",
    "2027-01-01",
    "In Stock",
    3,
    "CTZ-1124",
  ],
  [
    "Pantoprazole 40mg",
    "PTZ-040-24",
    "Pantocid",
    "Gastrointestinal",
    650,
    50,
    "Tablet",
    "2026-12-01",
    "In Stock",
    6,
    "PTZ-0831",
  ],
  [
    "Azithromycin 250mg",
    "AZT-250-18",
    "Azithral",
    "Antibiotic",
    540,
    40,
    "Tablet",
    "2026-03-01",
    "Expiring Soon",
    12,
    "AZT-2410",
  ],
  [
    "Metformin 500mg",
    "MET-500-31",
    "Gluformin",
    "Diabetes",
    320,
    50,
    "Tablet",
    "2026-08-01",
    "In Stock",
    4.5,
    "MET-0924",
  ],
  [
    "Ibuprofen 400mg",
    "IBU-400-07",
    "Brufen",
    "Pain Relief",
    120,
    150,
    "Tablet",
    "2026-06-01",
    "Low Stock",
    5,
    "IBU-2307",
  ],
  [
    "Cough Syrup",
    "CSY-100-11",
    "Benadryl",
    "Cough & Cold",
    0,
    20,
    "Bottle",
    "",
    "Out of Stock",
    95,
    "CSY-0918",
  ],
].map(
  (
    [
      name,
      sku,
      brand,
      category,
      stockQty,
      minStock,
      unit,
      expiryDate,
      status,
      price,
      batchNumber,
    ],
    i,
  ) => ({
    id: `demo-${i + 1}`,
    name,
    sku,
    brand,
    category,
    stockQty,
    minStock,
    unit,
    expiryDate,
    status,
    price,
    batchNumber,
  }),
);
export const getInventory = () => JSON.parse(localStorage.getItem(KEY) || "[]");
export function initializeInventory() {
  if (!getInventory().length)
    localStorage.setItem(KEY, JSON.stringify(seedInventory));
  return getInventory();
}
export const saveInventory = (items) =>
  localStorage.setItem(KEY, JSON.stringify(items));
export function filterInventory(items, query = "", status = "all") {
  const q = query.toLowerCase();
  return items.filter(
    (x) =>
      (status === "all" || x.status === status) &&
      (!q || [x.name, x.brand, x.sku].some((v) => v.toLowerCase().includes(q))),
  );
}
