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

export async function seedStarterMarketplaceData() {
  if (seedInitialized) {
    return { seeded: false, message: 'Starter marketplace catalog is already initialized.' };
  }
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      // Check if locations already seeded first (read-only fast path)
      const existingCountries = await db.select({ id: countries.id }).from(countries).limit(1);
      if (existingCountries.length > 0) {
        seedInitialized = true;
        return { seeded: false, message: 'Starter marketplace catalog is already initialized.' };
      }

      // 1. Platform Settings
      await db
        .insert(platformSettings)
        .values({ id: 1, brandName: 'Dwadie', traderOrderFee: '3.00', billingDayOfMonth: 29, traderSubscriptionFee: '50.00', traderTrialDays: 7, gracePeriodDays: 3 })
        .onConflictDoNothing();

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

  // 5. Configurable Product Categories (no mock traders, products, or fake live sessions)
  await db
    .insert(categories)
    .values([
      { slug: 'agric-groceries', name: 'Agric & Groceries', description: 'Fresh farm produce, grains, yams & staples', iconKey: 'sprout', subcategories: ['Vegetables', 'Yams & Tubers', 'Grains & Rice', 'Leafy Greens'], sortOrder: 1 },
      { slug: 'fashion-apparel', name: 'Fashion & Apparel', description: 'Clothing, kente, footwear & accessories', iconKey: 'shirt', subcategories: ['Women', 'Men', 'Traditional Wear', 'Footwear'], sortOrder: 2 },
      { slug: 'home-living', name: 'Home & Kitchen', description: 'Cookware, home decor & appliances', iconKey: 'home', subcategories: ['Cookware', 'Storage', 'Furniture'], sortOrder: 3 },
      { slug: 'electronics', name: 'Electronics & Phones', description: 'Smartphones, accessories & audio gear', iconKey: 'smartphone', subcategories: ['Phones', 'Chargers', 'Audio'], sortOrder: 4 },
      { slug: 'beauty-care', name: 'Beauty & Care', description: 'Natural shea butter, skincare & wellness', iconKey: 'sparkles', subcategories: ['Skincare', 'Haircare', 'Fragrance'], sortOrder: 5 },
      { slug: 'food-beverages', name: 'Fish & Poultry', description: 'Fresh catch, smoked fish & farm poultry', iconKey: 'fish', subcategories: ['Fresh Fish', 'Poultry', 'Beef & Goat'], sortOrder: 6 },
    ]);

      seedInitialized = true;
      return { seeded: true, message: 'Platform locations, facilities, pricing rules, and categories initialized.' };
    } finally {
      seedInFlight = null;
    }
  })();

  return seedInFlight;
}
