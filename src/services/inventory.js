export function generateSku(name = "", brand = "", quantity = "") {
  const part = (value, fallback) =>
    value
      .replace(/[^a-z0-9]/gi, "")
      .slice(0, 3)
      .toUpperCase() || fallback;
  const stock = String(quantity).replace(/\D/g, "") || "0";
  return `${part(name, "MED")}-${part(brand, "GEN")}-${stock}`;
}
