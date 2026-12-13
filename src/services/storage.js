// Only guest data belongs in persistent browser storage. The previous shared
// keys have no reliable owner and must never be imported into a user's account.
export const GUEST_PREFIX = "nutrisense_guest_";

export function resetGuestData() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(GUEST_PREFIX))
      .forEach((key) => localStorage.removeItem(key));
  } catch {
    // Browser storage may be disabled.
  }
}
