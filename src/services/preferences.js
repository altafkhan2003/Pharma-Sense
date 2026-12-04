const key = "pharmaSensePreferences";
const defaults = { compact: false, confirmDiscard: true };

export function readPreferences() {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return { ...defaults };
  }
}

export function savePreferences(preferences) {
  localStorage.setItem(key, JSON.stringify(preferences));
}

export function shouldConfirmDiscard() {
  return readPreferences().confirmDiscard !== false;
}
