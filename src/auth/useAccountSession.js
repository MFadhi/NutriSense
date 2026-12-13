import { useCallback, useEffect, useState } from "react";
import { getMe } from "../api/auth";
import { refreshSession } from "../api/client";
import { clearTokens, getRefreshToken, hasSession, setAccessToken, setRefreshToken } from "./tokenStore";

export function useAccountSession() {
  // undefined while restoring, null for a guest, otherwise the verified /me response.
  const [account, setAccount] = useState(() => hasSession() ? undefined : null);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const logout = useCallback(() => {
    clearTokens();
    setAccount(null);
    setRestoreFailed(false);
  }, []);

  useEffect(() => {
    // Stop persisting credentials left by older versions of NutriSense.
    try { localStorage.removeItem("nutrisense_auth"); } catch { /* disabled */ }
    window.addEventListener("nutrilens:signout", logout);
    return () => window.removeEventListener("nutrilens:signout", logout);
  }, [logout]);

  useEffect(() => {
    if (account !== undefined || restoreFailed) return;
    let active = true;
    const restore = async () => {
      try {
        if (import.meta.env.VITE_USE_MOCK !== "true") await refreshSession();
        if (!active) return;
        const me = await getMe();
        if (!me?.id) throw new Error("Missing account information.");
        if (active) setAccount(me);
      } catch (err) {
        if (!active) return;
        if (!hasSession() || [401, 404, 422].includes(err.status)) logout();
        else setRestoreFailed(true);
      }
    };
    restore();
    return () => { active = false; };
  }, [account, restoreFailed, logout]);

  const login = useCallback(async (token, refreshToken, user) => {
    setAccessToken(token);
    setRefreshToken(refreshToken);
    try {
      const me = await getMe();
      if (!me?.id || me.id !== user.id || getRefreshToken() !== refreshToken) {
        throw new Error("Could not verify this account. Sign in again.");
      }
      setAccount(me);
    } catch (err) {
      if (getRefreshToken() === refreshToken) logout();
      throw err;
    }
  }, [logout]);

  return { account, login, logout, restoreFailed, retry: () => setRestoreFailed(false) };
}
