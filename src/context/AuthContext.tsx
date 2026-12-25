import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, clearSessionToken, logOutFirebase } from '../lib/firebase.ts';
import type { AuthUser, PlatformSettings } from '../types.ts';

interface AuthContextValue {
  user: AuthUser | null;
  settings: PlatformSettings | null;
  loading: boolean;
  setAuthUser: (user: AuthUser | null) => void;
  refreshAuth: () => Promise<AuthUser | null>;
  refreshSettings: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  settings: null,
  loading: true,
  setAuthUser: () => {},
  refreshAuth: async () => null,
  refreshSettings: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);

  const setAuthUser = useCallback((next: AuthUser | null) => {
    setUser(next);
    setLoading(false);
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/settings/public');
      if (res.ok) {
        const data = (await res.json()) as { settings: PlatformSettings };
        setSettings(data.settings);
      }
    } catch {
      // ignore transient error
    }
  }, []);

  const refreshAuth = useCallback(async (): Promise<AuthUser | null> => {
    try {
      const res = await apiFetch('/api/auth/me');
      if (res.ok) {
        const data = (await res.json()) as { user: AuthUser | null };
        if (!data.user) {
          clearSessionToken();
        }
        setUser(data.user);
        return data.user;
      }
      if (res.status === 401) {
        clearSessionToken();
        setUser(null);
        return null;
      }
      return null;
    } catch {
      // Keep current in-memory user on transient network errors
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      await logOutFirebase().catch(() => {});
    } finally {
      clearSessionToken();
      try {
        window.sessionStorage.removeItem('dwadie_entered_market');
      } catch {
        // ignore storage errors
      }
      setUser(null);
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
    void refreshAuth();
  }, [refreshAuth, refreshSettings]);

  return (
    <AuthContext.Provider value={{ user, settings, loading, setAuthUser, refreshAuth, refreshSettings, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
