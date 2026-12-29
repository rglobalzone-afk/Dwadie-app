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
  'kitchen-dining': '/images/cat_home_living.jpg',
  'computers-tablets': '/images/cat_electronics.jpg',
  'solar-power': '/images/cat_building.jpg',
  'jewellery-watches': '/images/cat_beauty.jpg',
  'bags-luggage': '/images/cat_fashion_women.jpg',
  'fabrics-textiles': '/images/cat_fashion_men.jpg',
  'furniture-decor': '/images/cat_home_living.jpg',
  'catering-provisions': '/images/cat_wholesale.jpg',
  'agriculture-inputs': '/images/product_yam.jpg',
  'pets-animals': '/images/product_greens.jpg',
  'toys-games': '/images/cat_fashion_children.jpg',
  'musical-instruments': '/images/cat_electronics.jpg',
  'security-cctv': '/images/cat_phones.jpg',
  'other-products': '/images/product_greens.jpg',
};

export function resolveCategoryImageUrl(slug?: string | null, imageUrl?: string | null): string | null {
  const custom = typeof imageUrl === 'string' ? imageUrl.trim() : '';
  if (custom) return custom;
  if (!slug) return null;
  return DEFAULT_CATEGORY_IMAGES[slug.trim().toLowerCase()] ?? null;
}
