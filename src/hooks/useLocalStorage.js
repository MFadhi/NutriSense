import { useEffect, useState } from "react";
import { GUEST_PREFIX } from "../services/storage";

// The parent is keyed by login. Signed-in state lives in memory and is
// hydrated from the authenticated API on every new session.
export function useGuestStorage(isGuest, name, initialValue) {
  const key = GUEST_PREFIX + name;
  const [value, setValue] = useState(() => {
    if (!isGuest) return initialValue;
    try {
      return JSON.parse(localStorage.getItem(key)) ?? initialValue;
    } catch {
      return initialValue;
    }
  });

  useEffect(() => {
    if (!isGuest) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Guest mode can still run in memory.
    }
  }, [isGuest, key, value]);

  return [value, setValue];
}
