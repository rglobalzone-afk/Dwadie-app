import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, clearSessionToken, logOutFirebase } from '../lib/firebase.ts';
import type { AuthUser, PlatformSettings } from '../types.ts';

interface AuthContextValue {
  user: AuthUser | null;
  settings: PlatformSettings | null;
  loading: boolean;
  refreshAuth: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  settings: null,
  loading: true,
  refreshAuth: async () => {},
  refreshSettings: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [loading, setLoading] = useState(true);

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

  const refreshAuth = useCallback(async () => {
    try {
      const res = await apiFetch('/api/auth/me');
      if (res.ok) {
        const data = (await res.json()) as { user: AuthUser | null };
        if (!data.user) {
          clearSessionToken();
        }
        setUser(data.user);
      } else {
        if (res.status === 401) {
          clearSessionToken();
        }
        setUser(null);
      }
    } catch {
      setUser(null);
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
      setUser(null);
    }
  }, []);

  useEffect(() => {
    void refreshSettings();
    void refreshAuth();
  }, [refreshAuth, refreshSettings]);

  return (
    <AuthContext.Provider value={{ user, settings, loading, refreshAuth, refreshSettings, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
