const prefix = "pharmasense:sale-draft:";
export const saleDraftLogoutKey = "pharmasense:sale-draft-logout";
export const saleDraftLifetime = 30 * 60 * 1000;

function storageKey(user) {
  return user?.id && user?.storeId
    ? `${prefix}${user.storeId}:${user.id}`
    : null;
}

export function readSaleDraft(user) {
  const scope = storageKey(user);
  if (!scope) return null;
  try {
    const saved = JSON.parse(sessionStorage.getItem(scope));
    if (!saved?.key) return null;
    if (saved.expiresAt > Date.now()) return saved;
    if (saved.pending) {
      const marker = { key: saved.key, pending: true };
      sessionStorage.setItem(scope, JSON.stringify(marker));
      return marker;
    }
    sessionStorage.removeItem(scope);
  } catch {
    // A session without browser storage can still work while the page is open.
  }
  return null;
}

export function saveSaleDraft(user, draft) {
  const scope = storageKey(user);
  if (!scope) return false;
  try {
    const { key, pending, expiresAt, payment, cart } = draft;
    const safeCart = cart.map(
      ({
        id,
        sku,
        name,
        brand,
        baseUnit,
        packageUnit,
        stockQty,
        stockInBaseUnits,
        looseSaleAllowed,
        unitSellingPrice,
        quantity,
        quantityMode,
      }) => ({
        id,
        sku,
        name,
        brand,
        baseUnit,
        packageUnit,
        stockQty,
        stockInBaseUnits,
        looseSaleAllowed,
        unitSellingPrice,
        quantity,
        quantityMode,
      }),
    );
    sessionStorage.setItem(
      scope,
      JSON.stringify(
        expiresAt > Date.now()
          ? { key, pending, expiresAt, payment, cart: safeCart }
          : { key, pending },
      ),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearSaleDraft(user, key) {
  const scope = storageKey(user);
  if (!scope) return;
  try {
    if (JSON.parse(sessionStorage.getItem(scope))?.key === key)
      sessionStorage.removeItem(scope);
  } catch {
    // No readable draft is available.
  }
}

export function clearSaleDrafts() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith(prefix)) sessionStorage.removeItem(key);
    }
  } catch {
    // The browser may disable storage for this origin.
  }
}

export function discardSaleDraftsOnLogout() {
  clearSaleDrafts();
  try {
    localStorage.setItem(saleDraftLogoutKey, String(Date.now()));
  } catch {
    // The current tab has already cleared its local draft.
  }
}
