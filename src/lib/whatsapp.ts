/**
 * Safe client-side helpers for WhatsApp click-to-chat links and display formatting.
 * Accepts Ghanaian (+233 / 0XXXXXXXXX) and international numbers.
 */
export function normalizeDigitsForWaMe(rawPhone?: string | null): string | null {
  if (!rawPhone) return null;
  let cleaned = rawPhone.trim().replace(/[\s\-().]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('00')) {
    cleaned = cleaned.slice(2);
  } else if (cleaned.startsWith('+')) {
    cleaned = cleaned.slice(1);
  } else if (/^0\d{9}$/.test(cleaned)) {
    cleaned = `233${cleaned.slice(1)}`;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  return digits;
}

export function buildWhatsAppUrl(rawPhone?: string | null, message?: string): string | null {
  const digits = normalizeDigitsForWaMe(rawPhone);
  if (!digits) return null;
  const base = `https://wa.me/${digits}`;
  if (!message || !message.trim()) return base;
  return `${base}?text=${encodeURIComponent(message.trim())}`;
}

export function isSyntheticWhatsAppEmail(email?: string | null): boolean {
  if (!email) return false;
  return email.toLowerCase().endsWith('@whatsapp.dwadie.local');
}

export function displayAccountContact(
  email?: string | null,
  whatsappNumber?: string | null,
  phone?: string | null,
): string {
  if (email && !isSyntheticWhatsAppEmail(email)) return email;
  return whatsappNumber || phone || 'WhatsApp account';
}

export function isSafeEvidenceUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
