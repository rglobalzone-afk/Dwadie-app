// Shared GhanaPost GPS Digital Address utilities & real coordinate math (no fake coordinates)

export const GHANA_GPS_REGION_PREFIXES: Record<string, string> = {
  GA: 'Greater Accra Region',
  GD: 'Greater Accra Region',
  GE: 'Greater Accra Region',
  GL: 'Greater Accra Region',
  GM: 'Greater Accra Region',
  GS: 'Greater Accra Region',
  GT: 'Greater Accra Region',
  GW: 'Greater Accra Region',
  GZ: 'Greater Accra Region',
  AK: 'Ashanti Region',
  AA: 'Ashanti Region',
  AB: 'Ashanti Region',
  AE: 'Ashanti Region',
  AF: 'Ashanti Region',
  AS: 'Ashanti Region',
  CG: 'Central Region',
  CC: 'Central Region',
  CE: 'Central Region',
  CM: 'Central Region',
  EG: 'Eastern Region',
  EA: 'Eastern Region',
  EE: 'Eastern Region',
  EK: 'Eastern Region',
  WG: 'Western Region',
  WS: 'Western Region',
  WK: 'Western Region',
  WR: 'Western Region',
  WT: 'Western Region',
  WN: 'Western North Region',
  BG: 'Bono Region',
  BS: 'Bono Region',
  BA: 'Bono Region',
  BE: 'Bono East Region',
  BT: 'Bono East Region',
  BK: 'Bono East Region',
  AH: 'Ahafo Region',
  NG: 'Northern Region',
  NT: 'Northern Region',
  NE: 'North East Region',
  SV: 'Savannah Region',
  UE: 'Upper East Region',
  UB: 'Upper East Region',
  UW: 'Upper West Region',
  VR: 'Volta Region',
  VH: 'Volta Region',
  VS: 'Volta Region',
  OT: 'Oti Region',
};

const GHANA_POST_GPS_RE = /^([A-Z]{2})-(\d{3,4})-(\d{4})$/;

export function normalizeGhanaPostGps(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!cleaned) return '';
  // Allow user to omit dashes e.g. GA1838164
  if (/^[A-Z]{2}\d{7,8}$/.test(cleaned)) {
    const prefix = cleaned.slice(0, 2);
    const rest = cleaned.slice(2);
    const midLen = rest.length - 4;
    return `${prefix}-${rest.slice(0, midLen)}-${rest.slice(midLen)}`;
  }
  return cleaned;
}

export function isValidGhanaPostGps(raw: string | null | undefined): boolean {
  const normalized = normalizeGhanaPostGps(raw);
  if (!normalized) return false;
  return GHANA_POST_GPS_RE.test(normalized);
}

export function getGhanaGpsRegionHint(raw: string | null | undefined): string | null {
  const normalized = normalizeGhanaPostGps(raw);
  if (normalized.length < 2) return null;
  const prefix = normalized.slice(0, 2);
  return GHANA_GPS_REGION_PREFIXES[prefix] ?? null;
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

export function isWithinGhanaBounds(lat: number, lng: number): boolean {
  return lat >= 4.5 && lat <= 11.4 && lng >= -3.5 && lng <= 1.4;
}

export function buildExternalMapUrl(lat: number, lng: number): string {
  return `https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat.toFixed(6))}&mlon=${encodeURIComponent(lng.toFixed(6))}#map=15/${encodeURIComponent(lat.toFixed(6))}/${encodeURIComponent(lng.toFixed(6))}`;
}

export function getDeliveryJobStatusLabel(status: string): string {
  switch (status) {
    case 'AWAITING_FLEET_COLLECTION':
      return 'Awaiting Rider Pickup';
    case 'ASSIGNED':
      return 'Rider Assigned';
    case 'IN_TRANSIT':
      return 'In Transit';
    case 'ARRIVED_AT_DELIVERY_POINT':
      return 'Arrived at Delivery Point';
    case 'OUT_FOR_HOME_DELIVERY':
      return 'Out for Home Delivery';
    case 'COMPLETED':
      return 'Delivered';
    case 'FAILED':
      return 'Delivery Issue';
    default:
      return status.replace(/_/g, ' ');
  }
}
