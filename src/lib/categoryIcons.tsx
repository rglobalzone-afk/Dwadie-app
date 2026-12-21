import {
  Baby,
  BookOpen,
  Boxes,
  Car,
  Dumbbell,
  Footprints,
  Hammer,
  HeartHandshake,
  Package,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sofa,
  Sparkles,
  Sprout,
  Stethoscope,
  Tv,
  Wrench,
  type LucideIcon,
} from 'lucide-react';

export function getCategoryIcon(iconKey: string): LucideIcon {
  switch (iconKey) {
    case 'tv':
      return Tv;
    case 'smartphone':
      return Smartphone;
    case 'shirt':
      return Shirt;
    case 'shopping-bag':
      return ShoppingBag;
    case 'baby':
      return Baby;
    case 'sparkles':
      return Sparkles;
    case 'shopping-basket':
      return ShoppingBasket;
    case 'sprout':
      return Sprout;
    case 'boxes':
      return Boxes;
    case 'sofa':
      return Sofa;
    case 'footprints':
      return Footprints;
    case 'car':
      return Car;
    case 'hammer':
      return Hammer;
    case 'heart-handshake':
      return HeartHandshake;
    case 'dumbbell':
      return Dumbbell;
    case 'book-open':
      return BookOpen;
    case 'stethoscope':
      return Stethoscope;
    case 'wrench':
      return Wrench;
    default:
      return Package;
  }
}

const TILE_PALETTES: Record<string, string> = {
  baby: 'from-[#0d2f68] to-[#1d5b8c] text-[#f5c418]',
  sofa: 'from-[#3b2f2f] to-[#6b4f3a] text-[#f5c418]',
  footprints: 'from-[#0a2540] to-[#1d4e89] text-[#f5c418]',
  car: 'from-[#182230] to-[#344054] text-[#f5c418]',
  hammer: 'from-[#422006] to-[#713f12] text-[#fde047]',
  'heart-handshake': 'from-[#064e3b] to-[#047857] text-[#fef08a]',
  dumbbell: 'from-[#07193f] to-[#0f3d7a] text-[#f5c418]',
  'book-open': 'from-[#1e3a5f] to-[#0c4a6e] text-[#f5c418]',
  stethoscope: 'from-[#065f46] to-[#0f766e] text-white',
  wrench: 'from-[#1f2937] to-[#374151] text-[#f5c418]',
};

export function getCategoryTileClass(iconKey: string): string {
  return TILE_PALETTES[iconKey] || 'from-[#07193f] to-[#0d2861] text-[#f5c418]';
}
