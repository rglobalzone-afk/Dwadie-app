/**
 * Default category thumbnail paths served from /public/images/.
 * Used as a fallback whenever a category row has no custom imageUrl in the database
 * (for example on a freshly provisioned or separate published database).
 * Any Head Admin-uploaded or DB-configured imageUrl always takes precedence.
 */
export const DEFAULT_CATEGORY_IMAGES: Record<string, string> = {
  electronics: '/images/cat_electronics.jpg',
  'phones-accessories': '/images/cat_phones.jpg',
  'fashion-men': '/images/cat_fashion_men.jpg',
  'fashion-apparel': '/images/cat_fashion_women.jpg',
  'fashion-children': '/images/cat_fashion_children.jpg',
  'beauty-care': '/images/cat_beauty.jpg',
  'agric-groceries': '/images/product_yam.jpg',
  'food-beverages': '/images/product_tomatoes.jpg',
  'wholesale-bulk': '/images/cat_wholesale.jpg',
  'home-living': '/images/cat_home_living.jpg',
  footwear: '/images/cat_footwear.jpg',
  'automotive-parts': '/images/cat_automotive.jpg',
  'building-hardware': '/images/cat_building.jpg',
  'baby-mother-care': '/images/cat_baby.jpg',
  'sports-fitness': '/images/cat_sports.jpg',
  'books-office': '/images/cat_books_office.jpg',
  'health-medical': '/images/cat_health.jpg',
  services: '/images/cat_services.jpg',
  'kitchen-dining': '/images/cat_kitchen_dining.jpg',
  'computers-tablets': '/images/cat_computers_tablets.jpg',
  'solar-power': '/images/cat_solar_power.jpg',
  'jewellery-watches': '/images/cat_jewellery_watches.jpg',
  'bags-luggage': '/images/cat_bags_luggage.jpg',
  'fabrics-textiles': '/images/cat_fabrics_textiles.jpg',
  'furniture-decor': '/images/cat_furniture_decor.svg',
  'catering-provisions': '/images/cat_provisions_pantry.svg',
  'agriculture-inputs': '/images/cat_farm_inputs.svg',
  'pets-animals': '/images/cat_pets_animals.svg',
  'toys-games': '/images/cat_toys_games.svg',
  'musical-instruments': '/images/cat_musical_instruments.svg',
  'security-cctv': '/images/cat_security_cctv.svg',
  'other-products': '/images/product_greens.jpg',
};

export function resolveCategoryImageUrl(slug?: string | null, imageUrl?: string | null): string | null {
  const custom = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (custom) return custom;
  if (!slug) return null;
  return DEFAULT_CATEGORY_IMAGES[slug.trim().toLowerCase()] ?? null;
}
