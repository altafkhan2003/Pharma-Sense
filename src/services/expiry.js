export const expiryAlerts = [
  {
    name: "Cough Syrup 100ml",
    brand: "Benadryl",
    batch: "B2045",
    date: "Aug 10, 2025",
    days: -1,
    state: "expired",
  },
  {
    name: "Amoxicillin 500mg",
    brand: "Amoxil",
    batch: "A1187",
    date: "Aug 14, 2025",
    days: 3,
    state: "week",
  },
  {
    name: "Paracetamol 500mg",
    brand: "Crocin",
    batch: "P3321",
    date: "Aug 16, 2025",
    days: 5,
    state: "week",
  },
  {
    name: "Azithromycin 250mg",
    brand: "Azithral",
    batch: "Z7764",
    date: "Aug 22, 2025",
    days: 11,
    state: "week",
  },
  {
    name: "Metformin 500mg",
    brand: "Gluformin",
    batch: "M5590",
    date: "Aug 28, 2025",
    days: 17,
    state: "month",
  },
  {
    name: "Ibuprofen 400mg",
    brand: "Brufen",
    batch: "B6732",
    date: "Sep 05, 2025",
    days: 25,
    state: "month",
  },
  {
    name: "Cetirizine 10mg",
    brand: "Zyrtec",
    batch: "C4421",
    date: "Sep 09, 2025",
    days: 29,
    state: "month",
  },
  {
    name: "Pantoprazole 40mg",
    brand: "Pantocid",
    batch: "P8810",
    date: "Sep 12, 2025",
    days: 32,
    state: "safe",
  },
];
export const filterExpiry = (items, query = "", state = "all") => {
  const q = query.toLowerCase();
  return items.filter(
    (x) =>
      (state === "all" || x.state === state) &&
      (!q ||
        [x.name, x.brand, x.batch].some((v) => v.toLowerCase().includes(q))),
  );
};

// Expiry status is calculated from inventory dates at render time.
export function inventoryExpiry(items, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return items
    .filter((item) => item.expiryDate)
    .map((item) => {
      const date = new Date(`${item.expiryDate}T00:00:00`);
      const days = Math.round((date - start) / 86400000);
      return {
        name: item.name,
        brand: item.brand,
        batch: item.batchNumber,
        date: date.toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
        days,
        state:
          days < 0
            ? "expired"
            : days <= 7
              ? "week"
              : days <= 30
                ? "month"
                : "safe",
      };
    })
    .sort((a, b) => a.days - b.days);
}
