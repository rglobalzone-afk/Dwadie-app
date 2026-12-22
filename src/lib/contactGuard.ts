export type ContactBlockCategory =
  | 'PHONE'
  | 'EMAIL_LINK'
  | 'PAYMENT_DIRECT'
  | 'ADDRESS'
  | 'SOLICITATION';

export interface ContactGuardResult {
  blocked: boolean;
  category: ContactBlockCategory | null;
  reason: string | null;
}

const NUMBER_WORDS = new Set([
  'zero', 'oh', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
]);

function hasWordEncodedPhone(text: string): boolean {
  const words = text
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  let streak = 0;
  for (const w of words) {
    if (NUMBER_WORDS.has(w)) {
      streak += 1;
      if (streak >= 7) return true;
    } else {
      streak = 0;
    }
  }
  return false;
}

function hasPhoneDigitSequence(text: string): boolean {
  // Match explicit international or spaced/dashed phone patterns with 7+ digits
  const phoneCandidates = text.match(/(?:\+|00)?\d[\d\s().\-/]{6,20}\d/g) || [];
  for (const raw of phoneCandidates) {
    const digitsOnly = raw.replace(/\D/g, '');
    if (digitsOnly.length >= 7 && digitsOnly.length <= 15) {
      // Avoid matching currency decimals like "100.00" or simple weight/price pairs
      if (/^\d{1,5}\.\d{2}$/.test(raw.trim())) continue;
      return true;
    }
  }
  return false;
}

const EMAIL_OR_LINK_PATTERNS: RegExp[] = [
  /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i,
  /\b[a-z0-9._%+-]+\s*(?:at|\(at\)|\[at\])\s*(?:gmail|yahoo|outlook|hotmail|icloud)\b/i,
  /(?:https?:\/\/|www\.)\S+/i,
  /\b(?:wa\.me|api\.whatsapp\.com|t\.me|telegram\.me|bit\.ly|tinyurl\.com|instagram\.com|facebook\.com|fb\.com|tiktok\.com|twitter\.com|x\.com|snapchat\.com)\b/i,
  /(?:^|\s)@[a-z0-9._]{3,30}\b/i,
];

const PAYMENT_DIRECT_PATTERNS: RegExp[] = [
  /\b(?:pay\s*(?:me\s*)?direct(?:ly)?|pay\s*outside|outside\s*(?:the\s*)?app|bypass\s*(?:the\s*)?app|off[\s-]*platform|off[\s-]*app)\b/i,
  /\b(?:send\s*(?:to\s*)?(?:my\s*)?momo|my\s*momo\s*(?:is|no|number|#)|momo\s*(?:no|number|#|:)|mobile\s*money\s*(?:no|number))\b/i,
  /\b(?:bank\s*account|account\s*(?:no|number|#)|acct\s*(?:no|number|#)|iban|swift\s*code|cashapp|zelle|venmo)\b/i,
];

const ADDRESS_PATTERNS: RegExp[] = [
  // GhanaPost digital GPS address e.g. GA-123-4567, AK-402-9821
  /\b[A-Z]{2}-\d{3,4}-\d{3,4}\b/i,
  /\b(?:p\.?\s*o\.?\s*box|digital\s*address|gps\s*address|house\s*(?:no|number|#)\s*\d+|plot\s*(?:no|number|#)\s*\d+|apt\s*(?:no|number|#)?\s*\d+)\b/i,
  /\b(?:my\s*(?:home|house|shop|stall|private|personal)\s*address|exact\s*address|meet\s*me\s*(?:at|outside|directly)|come\s*(?:to\s*my\s*)?(?:house|home|shop\s*directly))\b/i,
];

const SOLICITATION_PATTERNS: RegExp[] = [
  /\b(?:give|send|drop|share|dm|text|tell|write|pass)\s+(?:me\s+)?(?:your|ur|d)?\s*(?:phone|number|no\.?|digit|whatsapp|wa|contact|email|mail|address|location|gps|momo|account|ig|instagram|facebook|fb|telegram|snap|snapchat|tiktok|handle)\b/i,
  /\b(?:what(?:'s| is)|may i have|can i get|let me have)\s+(?:your|ur)\s*(?:phone|number|whatsapp|contact|email|address|momo|account|ig|instagram|facebook|telegram|handle)\b/i,
  /\b(?:call\s*me|text\s*me|whatsapp\s*me|dm\s*me|message\s*me\s*(?:on|via)\s*(?:whatsapp|ig|instagram|facebook|telegram|sms|phone)|reach\s*me\s*(?:on|at)|contact\s*me\s*(?:on|at|directly|outside)|hit\s*me\s*up\s*(?:on|at))\b/i,
  /\b(?:my\s*(?:phone|whatsapp|wa|number|no\.?|cell|line|contact|email|gmail|ig|instagram|facebook|fb|telegram|snap|tiktok)\s*(?:is|:|\bis\b))/i,
];

const REASON_BY_CATEGORY: Record<ContactBlockCategory, string> = {
  PHONE:
    'Blocked for your safety: phone and WhatsApp numbers cannot be shared in Dwadie live rooms. Keep all contact and orders inside the app.',
  EMAIL_LINK:
    'Blocked for your safety: emails, external links, and social media handles cannot be shared in live rooms.',
  PAYMENT_DIRECT:
    'Blocked for your safety: direct MoMo, bank details, and off-app payments are not allowed. Complete all payments securely inside Dwadie.',
  ADDRESS:
    'Blocked for your safety: personal addresses, house numbers, and digital GPS codes cannot be shared directly. Dwadie handles pickup and delivery.',
  SOLICITATION:
    'Blocked for your safety: asking for or sharing direct off-app contact details between customer and trader is not allowed.',
};

export function detectRestrictedContactInfo(input: string): ContactGuardResult {
  const text = (input || '').trim();
  if (!text) return { blocked: false, category: null, reason: null };

  if (hasPhoneDigitSequence(text) || hasWordEncodedPhone(text)) {
    return { blocked: true, category: 'PHONE', reason: REASON_BY_CATEGORY.PHONE };
  }
  if (EMAIL_OR_LINK_PATTERNS.some((re) => re.test(text))) {
    return { blocked: true, category: 'EMAIL_LINK', reason: REASON_BY_CATEGORY.EMAIL_LINK };
  }
  if (PAYMENT_DIRECT_PATTERNS.some((re) => re.test(text))) {
    return { blocked: true, category: 'PAYMENT_DIRECT', reason: REASON_BY_CATEGORY.PAYMENT_DIRECT };
  }
  if (ADDRESS_PATTERNS.some((re) => re.test(text))) {
    return { blocked: true, category: 'ADDRESS', reason: REASON_BY_CATEGORY.ADDRESS };
  }
  if (SOLICITATION_PATTERNS.some((re) => re.test(text))) {
    return { blocked: true, category: 'SOLICITATION', reason: REASON_BY_CATEGORY.SOLICITATION };
  }

  return { blocked: false, category: null, reason: null };
}

export const LIVE_SAFETY_RULES: string[] = [
  'Do not share phone numbers, WhatsApp, emails, or social handles in chat, audio, or video.',
  'Do not exchange home/stall addresses, digital GPS codes, or direct MoMo/bank details.',
  'All orders, bargaining, pickups, and deliveries stay protected inside Dwadie.',
];
