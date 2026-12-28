import { db } from '../db/index.ts';
import {
  platformSettings,
  countries,
  regions,
  cities,
  areas,
  categories,
  collectionCentres,
  deliveryPoints,
  deliveryPricingRules,
} from '../db/schema.ts';

let seedInitialized = false;
let seedInFlight: Promise<{ seeded: boolean; message: string }> | null = null;

const DEFAULT_CATEGORIES = [
  { slug: 'electronics', name: 'Electronics & TVs', description: 'Televisions, appliances, laptops & gadgets', iconKey: 'tv', imageUrl: '/images/cat_electronics.jpg', subcategories: ['TVs & Displays', 'Home Appliances', 'Laptops', 'Audio'], sortOrder: 1 },
  { slug: 'phones-accessories', name: 'Phones & Accessories', description: 'Smartphones, chargers, cases & power banks', iconKey: 'smartphone', imageUrl: '/images/cat_phones.jpg', subcategories: ['Smartphones', 'Chargers & Cables', 'Power Banks', 'Earbuds'], sortOrder: 2 },
  { slug: 'fashion-men', name: "Men's Fashion", description: "Men's clothing, shirts, kente & kaftans", iconKey: 'shirt', imageUrl: '/images/cat_fashion_men.jpg', subcategories: ['Shirts', 'Trousers', 'Kaftans & Traditional', 'Suits'], sortOrder: 3 },
  { slug: 'fashion-apparel', name: "Women's Fashion", description: "Dresses, kente, African print & bags", iconKey: 'shopping-bag', imageUrl: '/images/cat_fashion_women.jpg', subcategories: ['Dresses', 'African Print & Kente', 'Tops', 'Handbags'], sortOrder: 4 },
  { slug: 'fashion-children', name: "Children's Fashion", description: 'Kids clothing, school wear & shoes', iconKey: 'baby', imageUrl: '/images/cat_fashion_children.jpg', subcategories: ['Boys Wear', 'Girls Wear', 'School Wear', 'Kids Shoes'], sortOrder: 5 },
  { slug: 'beauty-care', name: 'Beauty & Personal Care', description: 'Shea butter, skincare, haircare & perfume', iconKey: 'sparkles', imageUrl: '/images/cat_beauty.jpg', subcategories: ['Skincare', 'Haircare', 'Shea & Natural', 'Fragrance'], sortOrder: 6 },
  { slug: 'agric-groceries', name: 'Agric & Groceries', description: 'Fresh farm produce, grains, yams & staples', iconKey: 'sprout', imageUrl: '/images/product_yam.jpg', subcategories: ['Vegetables', 'Yams & Tubers', 'Grains & Rice', 'Leafy Greens'], sortOrder: 7 },
  { slug: 'food-beverages', name: 'Food, Fish & Poultry', description: 'Fresh tomatoes, smoked fish, meat & drinks', iconKey: 'shopping-basket', imageUrl: '/images/product_tomatoes.jpg', subcategories: ['Fresh Produce', 'Fresh & Smoked Fish', 'Poultry & Meat', 'Beverages'], sortOrder: 8 },
  { slug: 'wholesale-bulk', name: 'Wholesale & Bulk', description: 'Bulk market supply, cartons & bales', iconKey: 'boxes', imageUrl: '/images/cat_wholesale.jpg', subcategories: ['Food Bulk', 'Clothing Bales', 'Provisions', 'Packaging'], sortOrder: 9 },
  { slug: 'home-living', name: 'Home & Living', description: 'Cookware, furniture, bedding & decor', iconKey: 'sofa', imageUrl: '/images/cat_home_living.jpg', subcategories: ['Cookware', 'Storage', 'Furniture', 'Bedding'], sortOrder: 10 },
  { slug: 'footwear', name: 'Footwear', description: 'Sneakers, sandals, heels & leather shoes', iconKey: 'footprints', imageUrl: '/images/cat_footwear.jpg', subcategories: ['Sneakers', 'Sandals', 'Formal Shoes', 'Slippers'], sortOrder: 11 },
  { slug: 'automotive-parts', name: 'Auto Parts & Tools', description: 'Car accessories, tyres, oils & spare parts', iconKey: 'car', imageUrl: '/images/cat_automotive.jpg', subcategories: ['Spare Parts', 'Tyres & Batteries', 'Car Oils', 'Accessories'], sortOrder: 12 },
  { slug: 'building-hardware', name: 'Building & Hardware', description: 'Cement, electricals, plumbing & tools', iconKey: 'hammer', imageUrl: '/images/cat_building.jpg', subcategories: ['Hand Tools', 'Electrical', 'Plumbing', 'Paint & Finish'], sortOrder: 13 },
  { slug: 'baby-mother-care', name: 'Baby & Mother Care', description: 'Diapers, baby food, gear & maternity', iconKey: 'heart-handshake', imageUrl: '/images/cat_baby.jpg', subcategories: ['Diapers & Wipes', 'Baby Food', 'Feeding', 'Maternity'], sortOrder: 14 },
  { slug: 'sports-fitness', name: 'Sports & Fitness', description: 'Gym gear, jerseys, balls & activewear', iconKey: 'dumbbell', imageUrl: '/images/cat_sports.jpg', subcategories: ['Jerseys', 'Gym Equipment', 'Football & Gear', 'Activewear'], sortOrder: 15 },
  { slug: 'books-office', name: 'Books & Office', description: 'Stationery, school supplies & printers', iconKey: 'book-open', imageUrl: '/images/cat_books_office.jpg', subcategories: ['Books', 'Stationery', 'School Supplies', 'Office Tech'], sortOrder: 16 },
  { slug: 'health-medical', name: 'Health & Wellness', description: 'Vitamins, supplements & first-aid supplies', iconKey: 'stethoscope', imageUrl: '/images/cat_health.jpg', subcategories: ['Vitamins', 'First Aid', 'Wellness', 'Personal Health'], sortOrder: 17 },
  { slug: 'services', name: 'Services & Repairs', description: 'Phone repair, tailoring & local services', iconKey: 'wrench', imageUrl: '/images/cat_services.jpg', subcategories: ['Repairs', 'Tailoring', 'Events', 'Errands'], sortOrder: 18 },
  { slug: 'other-products', name: 'Other Products', description: 'Everyday essentials & general market goods', iconKey: 'package', imageUrl: '/images/product_greens.jpg', subcategories: ['General', 'Gifts', 'Seasonal'], sortOrder: 19 },
];

export async function seedStarterMarketplaceData() {
  if (seedInitialized) {
    return { seeded: false, message: 'Starter marketplace catalog is already initialized.' };
  }
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      // Always ensure platform settings row and all 19 default categories exist (idempotent)
      await db
        .insert(platformSettings)
        .values({ id: 1, brandName: 'Dwadie', traderOrderFee: '3.00', billingDayOfMonth: 29, traderSubscriptionFee: '50.00', traderTrialDays: 7, gracePeriodDays: 3 })
        .onConflictDoNothing();

      await db
        .insert(categories)
        .values(DEFAULT_CATEGORIES)
        .onConflictDoNothing({ target: categories.slug });

      // Check if locations already seeded first (read-only fast path)
      const existingCountries = await db.select({ id: countries.id }).from(countries).limit(1);
      if (existingCountries.length > 0) {
        seedInitialized = true;
        return { seeded: false, message: 'Starter marketplace catalog is already initialized.' };
      }

  // 2. Countries → Regions → Cities → Areas
  const [gh] = await db
    .insert(countries)
    .values({ code: 'GH', name: 'Ghana', currencyCode: 'GHS', phonePrefix: '+233', active: true })
    .returning();

  const [ga] = await db
    .insert(regions)
    .values({ countryId: gh.id, code: 'GA', name: 'Greater Accra', active: true })
    .returning();
  const [ah] = await db
    .insert(regions)
    .values({ countryId: gh.id, code: 'AH', name: 'Ashanti Region', active: true })
    .returning();

  const [acc] = await db
    .insert(cities)
    .values({ regionId: ga.id, code: 'ACC', name: 'Accra', active: true })
    .returning();
  const [kum] = await db
    .insert(cities)
    .values({ regionId: ah.id, code: 'KUM', name: 'Kumasi', active: true })
    .returning();

  const [osu] = await db
    .insert(areas)
    .values({ cityId: acc.id, code: 'OSU', name: 'Osu / Mante', serviceZone: 'ACC-CENTRAL', active: true })
    .returning();
  const [tudu] = await db
    .insert(areas)
    .values({ cityId: acc.id, code: 'TUDU', name: 'Tudu / Makola', serviceZone: 'ACC-CENTRAL', active: true })
    .returning();
  const [eastLegon] = await db
    .insert(areas)
    .values({ cityId: acc.id, code: 'ELG', name: 'East Legon', serviceZone: 'ACC-NORTH', active: true })
    .returning();
  const [madina] = await db
    .insert(areas)
    .values({ cityId: acc.id, code: 'MAD', name: 'Madina Market', serviceZone: 'ACC-NORTH', active: true })
    .returning();
  const [adum] = await db
    .insert(areas)
    .values({ cityId: kum.id, code: 'ADM', name: 'Adum / Kejetia', serviceZone: 'KUM-CENTRAL', active: true })
    .returning();

  // 3. Collection Centres & Delivery Points (starter operational template)
  await db.insert(collectionCentres).values([
    {
      collectionCode: 'COL-GH-ACC-TUDU-001',
      name: 'Tudu Central Collection Centre',
      countryId: gh.id,
      regionId: ga.id,
      cityId: acc.id,
      areaId: tudu.id,
      streetAddress: 'Plot 14 Kinbu Road, Tudu, Accra',
      operatingHours: '06:30 - 19:00',
      coverageAreaIds: [tudu.id, osu.id, eastLegon.id, madina.id],
      capacityUnits: 600,
      active: true,
    },
    {
      collectionCode: 'COL-GH-KUM-ADM-001',
      name: 'Kejetia Trade Collection Centre',
      countryId: gh.id,
      regionId: ah.id,
      cityId: kum.id,
      areaId: adum.id,
      streetAddress: 'Gate B, Kejetia Market Road, Kumasi',
      operatingHours: '07:00 - 18:30',
      coverageAreaIds: [adum.id],
      capacityUnits: 450,
      active: true,
    },
  ]);

  await db.insert(deliveryPoints).values([
    {
      deliveryCode: 'DLV-GH-ACC-OSU-001',
      name: 'Osu Mante Delivery Point',
      countryId: gh.id,
      regionId: ga.id,
      cityId: acc.id,
      areaId: osu.id,
      streetAddress: 'Oxford Street Annex, Osu, Accra',
      pickupInstructions: 'Bring your 4-digit Pickup PIN and permanent Customer Market ID.',
      operatingHours: '08:00 - 20:00',
      coverageAreaIds: [osu.id, tudu.id],
      capacityUnits: 400,
      active: true,
    },
    {
      deliveryCode: 'DLV-GH-ACC-ELG-001',
      name: 'East Legon Pickup Hub',
      countryId: gh.id,
      regionId: ga.id,
      cityId: acc.id,
      areaId: eastLegon.id,
      streetAddress: 'Lagos Avenue Plaza, East Legon, Accra',
      pickupInstructions: 'Present your 4-digit Pickup PIN at Counter 2.',
      operatingHours: '08:00 - 20:00',
      coverageAreaIds: [eastLegon.id, madina.id],
      capacityUnits: 350,
      active: true,
    },
    {
      deliveryCode: 'DLV-GH-KUM-ADM-001',
      name: 'Adum Delivery Point',
      countryId: gh.id,
      regionId: ah.id,
      cityId: kum.id,
      areaId: adum.id,
      streetAddress: 'Prempeh II Street, Adum, Kumasi',
      pickupInstructions: 'Present your 4-digit Pickup PIN to the desk officer.',
      operatingHours: '08:00 - 19:00',
      coverageAreaIds: [adum.id],
      capacityUnits: 300,
      active: true,
    },
  ]);

  // 4. Default Configurable Delivery Pricing Rules (Standard & Premium paid by default)
  await db.insert(deliveryPricingRules).values([
    {
      name: 'Standard Delivery Point Pickup (Ghana)',
      countryId: gh.id,
      deliveryMethod: 'DELIVERY_POINT',
      serviceLevel: 'STANDARD',
      baseFee: '10.00',
      perKgFee: '1.50',
      active: true,
    },
    {
      name: 'Premium Fast Delivery Point Pickup (Ghana)',
      countryId: gh.id,
      deliveryMethod: 'DELIVERY_POINT',
      serviceLevel: 'PREMIUM',
      baseFee: '22.00',
      perKgFee: '2.00',
      active: true,
    },
    {
      name: 'Standard Home Delivery (Ghana)',
      countryId: gh.id,
      deliveryMethod: 'HOME_DELIVERY',
      serviceLevel: 'STANDARD',
      baseFee: '20.00',
      perKgFee: '2.00',
      active: true,
    },
    {
      name: 'Premium Fast Home Delivery (Ghana)',
      countryId: gh.id,
      deliveryMethod: 'HOME_DELIVERY',
      serviceLevel: 'PREMIUM',
      baseFee: '35.00',
      perKgFee: '2.50',
      active: true,
    },
  ]);

      // 5. All 19 default categories already ensured above via onConflictDoNothing
      seedInitialized = true;
      return { seeded: true, message: 'Platform locations, facilities, pricing rules, and all 19 categories initialized.' };
    } finally {
      seedInFlight = null;
    }
  })();

  return seedInFlight;
}
