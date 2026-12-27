import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, clearSessionToken, logOutFirebase } from '../lib/firebase.ts';
import type { AuthUser, CustomerCareContact, PlatformSettings } from '../types.ts';

interface AuthContextValue {
  user: AuthUser | null;
  settings: PlatformSettings | null;
  customerCare: CustomerCareContact | null;
  loading: boolean;
  setAuthUser: (user: AuthUser | null) => void;
  refreshAuth: () => Promise<AuthUser | null>;
  refreshSettings: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  settings: null,
  customerCare: null,
  loading: true,
  setAuthUser: () => {},
  refreshAuth: async () => null,
  refreshSettings: async () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [settings, setSettings] = useState<PlatformSettings | null>(null);
  const [customerCare, setCustomerCare] = useState<CustomerCareContact | null>(null);
  const [loading, setLoading] = useState(true);

  const setAuthUser = useCallback((next: AuthUser | null) => {
    setUser(next);
    setLoading(false);
  }, []);

  const refreshSettings = useCallback(async () => {
    const [settingsRes, contactRes] = await Promise.allSettled([
      fetch('/api/settings/public', { cache: 'no-store' }),
      fetch('/api/support/contact', { cache: 'no-store' }),
    ]);

    if (contactRes.status === 'fulfilled' && contactRes.value.ok) {
      try {
        const contactData = (await contactRes.value.json()) as { customerCare?: CustomerCareContact };
        if (contactData.customerCare) {
          setCustomerCare(contactData.customerCare);
        }
      } catch {
        // ignore parse error
      }
    }

    if (settingsRes.status === 'fulfilled' && settingsRes.value.ok) {
      try {
        const data = (await settingsRes.value.json()) as { settings: PlatformSettings };
        setSettings(data.settings);
        if (data.settings?.customerCare) {
          setCustomerCare((prev) => prev ?? data.settings.customerCare ?? null);
        }
      } catch {
        // ignore parse error
      }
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
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void refreshSettings();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [refreshAuth, refreshSettings]);

  return (
    <AuthContext.Provider value={{ user, settings, customerCare, loading, setAuthUser, refreshAuth, refreshSettings, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
