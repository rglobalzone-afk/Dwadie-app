import { apiFetch } from './firebase.ts';

export type PaystackChannel = 'mobile_money' | 'card';

export interface PaystackInitInfo {
  configured: boolean;
  mode?: 'LIVE' | 'TEST' | 'UNCONFIGURED';
  provider: string;
  status: string;
  authorizationUrl?: string | null;
  accessCode?: string | null;
  channels?: PaystackChannel[];
  note?: string;
}

export interface PaystackVerifyResponse {
  verified: boolean;
  alreadyConfirmed?: boolean;
  status: string;
  gatewayStatus?: string;
  channel?: string | null;
  paymentRef: string;
  purpose?: string;
  amount?: string;
  currencyCode?: string;
  parentOrderId?: string | null;
  walletBalance?: string;
  message?: string;
}

declare global {
  interface Window {
    PaystackPop?: new () => {
      resumeTransaction: (
        accessCode: string,
        callbacks?: {
          onSuccess?: (transaction: { reference: string; status?: string }) => void;
          onCancel?: () => void;
          onError?: (error: { message?: string }) => void;
        },
      ) => void;
    };
  }
}

let scriptPromise: Promise<boolean> | null = null;

export function loadPaystackInlineScript(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.PaystackPop) return Promise.resolve(true);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://js.paystack.co/v2/inline.js"]',
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.PaystackPop)));
      existing.addEventListener('error', () => {
        scriptPromise = null;
        resolve(false);
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://js.paystack.co/v2/inline.js';
    script.async = true;
    script.onload = () => resolve(Boolean(window.PaystackPop));
    script.onerror = () => {
      scriptPromise = null;
      resolve(false);
    };
    document.head.appendChild(script);
  });

  return scriptPromise;
}

/**
 * Launches Paystack Inline Checkout v2 inside the current window using the server-created access_code.
 * Returns true if the checkout overlay opened; false if the caller should show the authorizationUrl link fallback.
 */
export async function openPaystackInlineCheckout(params: {
  accessCode?: string | null;
  onSuccess: (reference: string) => void;
  onCancel?: () => void;
  onError?: (message: string) => void;
}): Promise<boolean> {
  if (!params.accessCode) return false;
  const loaded = await loadPaystackInlineScript();
  if (!loaded || !window.PaystackPop) return false;

  try {
    const popup = new window.PaystackPop();
    popup.resumeTransaction(params.accessCode, {
      onSuccess: (tx) => params.onSuccess(tx.reference),
      onCancel: () => params.onCancel?.(),
      onError: (err) => params.onError?.(err?.message || 'Paystack checkout encountered an error.'),
    });
    return true;
  } catch {
    return false;
  }
}

export async function verifyPaystackReference(reference: string): Promise<{
  ok: boolean;
  data: PaystackVerifyResponse;
}> {
  const res = await apiFetch(`/api/payments/verify/${encodeURIComponent(reference)}`);
  const data = (await res.json()) as PaystackVerifyResponse;
  return { ok: res.ok, data };
}

export function isSafePaystackUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return null;
    if (!parsed.hostname.endsWith('paystack.com') && !parsed.hostname.endsWith('paystack.co')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}
