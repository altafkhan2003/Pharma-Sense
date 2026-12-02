export function shouldConfirmDiscard() {
  try {
    return (
      JSON.parse(localStorage.getItem("pharmaSensePreferences") || "{}")
        .confirmDiscard !== false
    );
  } catch {
    return true;
  }
}
