export const pagePermissions = {
  stock: ["inventory.view"],
  expiry: ["inventory.view"],
  sales: ["sales.view", "sales.create"],
  invoice: ["sales.view"],
  orders: ["orders.view", "orders.create"],
  order: ["orders.view"],
  suppliers: ["suppliers.manage"],
  reports: ["reports.view"],
  users: ["owner"],
};

export function can(user, permission) {
  return Boolean(
    user && (user.role === "owner" || user.permissions?.includes(permission)),
  );
}

export function canOpen(user, page) {
  return (
    !pagePermissions[page] || pagePermissions[page].some((p) => can(user, p))
  );
}
