import fs from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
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
  { slug: 'kitchen-dining', name: 'Kitchen & Dining', description: 'Pots, blenders, flasks, plates & utensils', iconKey: 'utensils', imageUrl: '/images/cat_kitchen_dining.jpg', subcategories: ['Cookware & Pots', 'Blenders & Appliances', 'Flasks & Storage', 'Tableware'], sortOrder: 19 },
  { slug: 'computers-tablets', name: 'Computers & Tablets', description: 'Laptops, tablets, monitors, routers & printers', iconKey: 'laptop', imageUrl: '/images/cat_computers_tablets.jpg', subcategories: ['Laptops', 'Tablets', 'Networking & WiFi', 'Printers & Ink'], sortOrder: 20 },
  { slug: 'solar-power', name: 'Solar & Backup Power', description: 'Solar panels, inverters, generators & UPS', iconKey: 'sun', imageUrl: '/images/cat_solar_power.jpg', subcategories: ['Solar Panels', 'Inverters & Batteries', 'Generators', 'Power Stabilizers'], sortOrder: 21 },
  { slug: 'jewellery-watches', name: 'Jewellery & Watches', description: 'Gold-plated sets, watches, rings & beads', iconKey: 'watch', imageUrl: '/images/cat_jewellery_watches.jpg', subcategories: ['Watches', 'Necklaces & Sets', 'Rings & Bracelets', 'Traditional Beads'], sortOrder: 22 },
  { slug: 'bags-luggage', name: 'Bags & Luggage', description: 'Backpacks, suitcases, purses & travel bags', iconKey: 'briefcase', imageUrl: '/images/cat_bags_luggage.jpg', subcategories: ['Handbags & Purses', 'Backpacks', 'Travel Suitcases', 'School Bags'], sortOrder: 23 },
  { slug: 'fabrics-textiles', name: 'Kente, Fabrics & Lace', description: 'Kente cloth, Ankara wax, lace & sewing materials', iconKey: 'scissors', imageUrl: '/images/cat_fabrics_textiles.jpg', subcategories: ['Kente Cloth', 'Ankara & Wax Print', 'Lace & Bridal', 'Tailoring Supplies'], sortOrder: 24 },
  { slug: 'furniture-decor', name: 'Furniture & Decor', description: 'Sofas, beds, wardrobes, curtains & carpets', iconKey: 'armchair', imageUrl: '/images/cat_furniture_decor.svg', subcategories: ['Sofas & Chairs', 'Beds & Mattresses', 'Wardrobes & Tables', 'Curtains & Carpets'], sortOrder: 25 },
  { slug: 'catering-provisions', name: 'Provisions & Pantry', description: 'Cooking oil, tinned goods, sugar, tea & snacks', iconKey: 'coffee', imageUrl: '/images/cat_provisions_pantry.svg', subcategories: ['Cooking Oil & Spices', 'Canned & Dry Goods', 'Dairy, Tea & Milo', 'Snacks & Biscuits'], sortOrder: 26 },
  { slug: 'agriculture-inputs', name: 'Farm Inputs & Livestock', description: 'Seeds, fertilizers, feed, poultry & tools', iconKey: 'wheat', imageUrl: '/images/cat_farm_inputs.svg', subcategories: ['Seeds & Seedlings', 'Fertilizers & Agro-Chem', 'Animal & Poultry Feed', 'Farm Tools'], sortOrder: 27 },
  { slug: 'pets-animals', name: 'Pets & Animal Care', description: 'Pet food, cages, accessories & care', iconKey: 'paw-print', imageUrl: '/images/cat_pets_animals.svg', subcategories: ['Dog & Cat Food', 'Cages & Kennels', 'Grooming & Health', 'Livestock Supplies'], sortOrder: 28 },
  { slug: 'toys-games', name: 'Toys, Games & Gifts', description: 'Kids toys, board games, consoles & gift hampers', iconKey: 'gamepad-2', imageUrl: '/images/cat_toys_games.svg', subcategories: ['Educational Toys', 'Video Games & Consoles', 'Board Games', 'Gift Hampers'], sortOrder: 29 },
  { slug: 'musical-instruments', name: 'Music & Event Gear', description: 'Speakers, mics, keyboards, PA systems & lighting', iconKey: 'music', imageUrl: '/images/cat_musical_instruments.svg', subcategories: ['PA Speakers & Mixers', 'Microphones', 'Keyboards & Guitars', 'Stage & Event Lights'], sortOrder: 30 },
  { slug: 'security-cctv', name: 'Security & Smart Home', description: 'CCTV cameras, door locks, alarms & intercoms', iconKey: 'shield', imageUrl: '/images/cat_security_cctv.svg', subcategories: ['CCTV Cameras', 'Smart Locks', 'Solar Security Lights', 'Alarms & Intercoms'], sortOrder: 31 },
  { slug: 'other-products', name: 'Other Products', description: 'Everyday essentials & general market goods', iconKey: 'package', imageUrl: '/images/product_greens.jpg', subcategories: ['General', 'Gifts', 'Seasonal'], sortOrder: 32 },
];

const REPEATED_CATEGORY_IMAGE_UPGRADES: Array<{ slug: string; oldUrl: string; newUrl: string }> = [
  { slug: 'kitchen-dining', oldUrl: '/images/cat_home_living.jpg', newUrl: '/images/cat_kitchen_dining.jpg' },
  { slug: 'computers-tablets', oldUrl: '/images/cat_electronics.jpg', newUrl: '/images/cat_computers_tablets.jpg' },
  { slug: 'solar-power', oldUrl: '/images/cat_building.jpg', newUrl: '/images/cat_solar_power.jpg' },
  { slug: 'jewellery-watches', oldUrl: '/images/cat_beauty.jpg', newUrl: '/images/cat_jewellery_watches.jpg' },
  { slug: 'bags-luggage', oldUrl: '/images/cat_fashion_women.jpg', newUrl: '/images/cat_bags_luggage.jpg' },
  { slug: 'fabrics-textiles', oldUrl: '/images/cat_fashion_men.jpg', newUrl: '/images/cat_fabrics_textiles.jpg' },
  { slug: 'furniture-decor', oldUrl: '/images/cat_home_living.jpg', newUrl: '/images/cat_furniture_decor.svg' },
  { slug: 'catering-provisions', oldUrl: '/images/cat_wholesale.jpg', newUrl: '/images/cat_provisions_pantry.svg' },
  { slug: 'agriculture-inputs', oldUrl: '/images/product_yam.jpg', newUrl: '/images/cat_farm_inputs.svg' },
  { slug: 'pets-animals', oldUrl: '/images/product_greens.jpg', newUrl: '/images/cat_pets_animals.svg' },
  { slug: 'toys-games', oldUrl: '/images/cat_fashion_children.jpg', newUrl: '/images/cat_toys_games.svg' },
  { slug: 'musical-instruments', oldUrl: '/images/cat_electronics.jpg', newUrl: '/images/cat_musical_instruments.svg' },
  { slug: 'security-cctv', oldUrl: '/images/cat_phones.jpg', newUrl: '/images/cat_security_cctv.svg' },
];

interface BundledLocationFile {
  countries: Array<{ id: string; code: string; name: string; currencyCode?: string; phonePrefix?: string; active?: boolean }>;
  regions: Array<{ id: string; countryId: string; code: string; name: string; active?: boolean }>;
  cities: Array<{ id: string; regionId: string; code: string; name: string; active?: boolean }>;
  areas: Array<{
    id: string;
    cityId: string;
    code: string;
    name: string;
    district?: string;
    landmark?: string;
    serviceZone?: string;
    deliveryPointEnabled?: boolean;
    homeDeliveryEnabled?: boolean;
    premiumDeliveryEnabled?: boolean;
    active?: boolean;
  }>;
  deliveryPoints?: Array<{
    id: string;
    deliveryCode: string;
    name: string;
    countryId: string;
    regionId: string;
    cityId: string;
    areaId: string;
    district?: string;
    landmark?: string;
    streetAddress: string;
    pickupInstructions?: string;
    operatingHours?: string;
    capacityUnits?: number;
    active?: boolean;
  }>;
  collectionCentres?: Array<{
    id: string;
    collectionCode: string;
    name: string;
    countryId: string;
    regionId: string;
    cityId: string;
    areaId: string;
    streetAddress: string;
    operatingHours?: string;
    capacityUnits?: number;
    active?: boolean;
  }>;
}

function loadBundledGhanaLocations(): BundledLocationFile | null {
  try {
    const filePath = path.resolve(process.cwd(), 'src/data/ghanaLocations.json');
    if (!fs.existsSync(filePath)) return null;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8')) as Partial<BundledLocationFile>;
    if (
      Array.isArray(raw.countries) &&
      raw.countries.length > 0 &&
      Array.isArray(raw.regions) &&
      Array.isArray(raw.cities) &&
      Array.isArray(raw.areas)
    ) {
      return raw as BundledLocationFile;
    }
  } catch (err) {
    console.warn('Could not read bundled ghanaLocations.json:', err instanceof Error ? err.message : String(err));
  }
  return null;
}

async function seedFullGhanaLocationsIdempotent(): Promise<{ addedLocations: boolean; regionCount: number; cityCount: number; areaCount: number }> {
  const bundled = loadBundledGhanaLocations();
  if (!bundled) {
    // Fallback minimal seed only if JSON file is somehow absent
    const existingCountries = await db.select({ id: countries.id }).from(countries).limit(1);
    if (existingCountries.length > 0) {
      return { addedLocations: false, regionCount: 0, cityCount: 0, areaCount: 0 };
    }
    const [gh] = await db
      .insert(countries)
      .values({ code: 'GH', name: 'Ghana', currencyCode: 'GHS', phonePrefix: '+233', active: true })
      .onConflictDoNothing({ target: countries.code })
      .returning();
    if (!gh) return { addedLocations: false, regionCount: 0, cityCount: 0, areaCount: 0 };
    const [ga] = await db
      .insert(regions)
      .values({ countryId: gh.id, code: 'GA', name: 'Greater Accra Region', active: true })
      .onConflictDoNothing({ target: [regions.countryId, regions.code] })
      .returning();
    if (ga) {
      const [acc] = await db
        .insert(cities)
        .values({ regionId: ga.id, code: 'ACC', name: 'Accra', active: true })
        .onConflictDoNothing({ target: [cities.regionId, cities.code] })
        .returning();
      if (acc) {
        await db
          .insert(areas)
          .values({ cityId: acc.id, code: 'TUDU', name: 'Tudu / Makola', serviceZone: 'ACC-CENTRAL', active: true })
          .onConflictDoNothing({ target: [areas.cityId, areas.code] });
      }
    }
    return { addedLocations: true, regionCount: 1, cityCount: 1, areaCount: 1 };
  }

  // 1. Countries (upsert by code, keep any existing DB UUIDs intact)
  const existingCountryRows = await db.select().from(countries);
  const beforeRegions = await db.select({ id: regions.id }).from(regions);
  const beforeCities = await db.select({ id: cities.id }).from(cities);
  const beforeAreas = await db.select({ id: areas.id }).from(areas);

  await db
    .insert(countries)
    .values(
      bundled.countries.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        currencyCode: c.currencyCode ?? 'GHS',
        phonePrefix: c.phonePrefix ?? '+233',
        active: c.active ?? true,
      })),
    )
    .onConflictDoNothing({ target: countries.code });

  const dbCountries = await db.select().from(countries);
  const dbCountryByCode = new Map(dbCountries.map((c) => [c.code, c]));
  const countryIdMap = new Map<string, string>();
  for (const jc of bundled.countries) {
    const match = dbCountryByCode.get(jc.code);
    if (match) countryIdMap.set(jc.id, match.id);
  }

  // 2. All 16 Regions (mapped to actual DB country IDs so existing DBs never hit FK errors)
  const regionValues = bundled.regions
    .map((r) => {
      const dbCountryId = countryIdMap.get(r.countryId);
      if (!dbCountryId) return null;
      return {
        id: r.id,
        countryId: dbCountryId,
        code: r.code,
        name: r.name,
        active: r.active ?? true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (regionValues.length > 0) {
    await db
      .insert(regions)
      .values(regionValues)
      .onConflictDoNothing({ target: [regions.countryId, regions.code] });
  }

  // Align starter label "Greater Accra" -> "Greater Accra Region" to match AI Studio display
  await db
    .update(regions)
    .set({ name: 'Greater Accra Region' })
    .where(eq(regions.name, 'Greater Accra'));

  const dbRegions = await db.select().from(regions);
  const dbRegionByKey = new Map(dbRegions.map((r) => [`${r.countryId}:${r.code}`, r]));
  const regionIdMap = new Map<string, string>();
  for (const jr of bundled.regions) {
    const dbCountryId = countryIdMap.get(jr.countryId);
    if (!dbCountryId) continue;
    const match = dbRegionByKey.get(`${dbCountryId}:${jr.code}`);
    if (match) regionIdMap.set(jr.id, match.id);
  }

  // 3. All 92 Cities / Towns
  const cityValues = bundled.cities
    .map((c) => {
      const dbRegionId = regionIdMap.get(c.regionId);
      if (!dbRegionId) return null;
      return {
        id: c.id,
        regionId: dbRegionId,
        code: c.code,
        name: c.name,
        active: c.active ?? true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (cityValues.length > 0) {
    await db
      .insert(cities)
      .values(cityValues)
      .onConflictDoNothing({ target: [cities.regionId, cities.code] });
  }

  const dbCities = await db.select().from(cities);
  const dbCityByKey = new Map(dbCities.map((c) => [`${c.regionId}:${c.code}`, c]));
  const cityIdMap = new Map<string, string>();
  for (const jc of bundled.cities) {
    const dbRegionId = regionIdMap.get(jc.regionId);
    if (!dbRegionId) continue;
    const match = dbCityByKey.get(`${dbRegionId}:${jc.code}`);
    if (match) cityIdMap.set(jc.id, match.id);
  }

  // 4. All 101 Areas
  const areaValues = bundled.areas
    .map((a) => {
      const dbCityId = cityIdMap.get(a.cityId);
      if (!dbCityId) return null;
      return {
        id: a.id,
        cityId: dbCityId,
        code: a.code,
        name: a.name,
        district: a.district ?? '',
        landmark: a.landmark ?? '',
        serviceZone: a.serviceZone ?? 'ZONE-A',
        deliveryPointEnabled: a.deliveryPointEnabled ?? true,
        homeDeliveryEnabled: a.homeDeliveryEnabled ?? true,
        premiumDeliveryEnabled: a.premiumDeliveryEnabled ?? true,
        active: a.active ?? true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (areaValues.length > 0) {
    await db
      .insert(areas)
      .values(areaValues)
      .onConflictDoNothing({ target: [areas.cityId, areas.code] });
  }

  const dbAreas = await db.select().from(areas);
  const dbAreaByKey = new Map(dbAreas.map((a) => [`${a.cityId}:${a.code}`, a]));
  const areaIdMap = new Map<string, string>();
  for (const ja of bundled.areas) {
    const dbCityId = cityIdMap.get(ja.cityId);
    if (!dbCityId) continue;
    const match = dbAreaByKey.get(`${dbCityId}:${ja.code}`);
    if (match) areaIdMap.set(ja.id, match.id);
  }

  // 5. Starter Collection Centres & Delivery Points (idempotent by unique code)
  const colValues = (bundled.collectionCentres ?? [])
    .map((col) => {
      const countryId = countryIdMap.get(col.countryId);
      const regionId = regionIdMap.get(col.regionId);
      const cityId = cityIdMap.get(col.cityId);
      const areaId = areaIdMap.get(col.areaId);
      if (!countryId || !regionId || !cityId || !areaId) return null;
      return {
        collectionCode: col.collectionCode,
        name: col.name,
        countryId,
        regionId,
        cityId,
        areaId,
        streetAddress: col.streetAddress,
        operatingHours: col.operatingHours ?? '07:00 - 18:30',
        coverageAreaIds: [areaId],
        capacityUnits: col.capacityUnits ?? 450,
        active: col.active ?? true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (colValues.length > 0) {
    await db
      .insert(collectionCentres)
      .values(colValues)
      .onConflictDoNothing({ target: collectionCentres.collectionCode });
  }

  const dpValues = (bundled.deliveryPoints ?? [])
    .map((dp) => {
      const countryId = countryIdMap.get(dp.countryId);
      const regionId = regionIdMap.get(dp.regionId);
      const cityId = cityIdMap.get(dp.cityId);
      const areaId = areaIdMap.get(dp.areaId);
      if (!countryId || !regionId || !cityId || !areaId) return null;
      return {
        deliveryCode: dp.deliveryCode,
        name: dp.name,
        countryId,
        regionId,
        cityId,
        areaId,
        streetAddress: dp.streetAddress,
        pickupInstructions: dp.pickupInstructions ?? 'Present your 4-digit Pickup PIN to the desk officer.',
        operatingHours: dp.operatingHours ?? '08:00 - 19:00',
        coverageAreaIds: [areaId],
        capacityUnits: dp.capacityUnits ?? 300,
        active: dp.active ?? true,
      };
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);

  if (dpValues.length > 0) {
    await db
      .insert(deliveryPoints)
      .values(dpValues)
      .onConflictDoNothing({ target: deliveryPoints.deliveryCode });
  }

  // 6. Default Configurable Delivery Pricing Rules (only when empty so admin edits are preserved)
  const existingRules = await db.select({ id: deliveryPricingRules.id }).from(deliveryPricingRules).limit(1);
  const ghCountry = dbCountryByCode.get('GH');
  if (existingRules.length === 0 && ghCountry) {
    await db.insert(deliveryPricingRules).values([
      {
        name: 'Standard Delivery Point Pickup (Ghana)',
        countryId: ghCountry.id,
        deliveryMethod: 'DELIVERY_POINT',
        serviceLevel: 'STANDARD',
        baseFee: '10.00',
        perKgFee: '1.50',
        active: true,
      },
      {
        name: 'Premium Fast Delivery Point Pickup (Ghana)',
        countryId: ghCountry.id,
        deliveryMethod: 'DELIVERY_POINT',
        serviceLevel: 'PREMIUM',
        baseFee: '22.00',
        perKgFee: '2.00',
        active: true,
      },
      {
        name: 'Standard Home Delivery (Ghana)',
        countryId: ghCountry.id,
        deliveryMethod: 'HOME_DELIVERY',
        serviceLevel: 'STANDARD',
        baseFee: '20.00',
        perKgFee: '2.00',
        active: true,
      },
      {
        name: 'Premium Fast Home Delivery (Ghana)',
        countryId: ghCountry.id,
        deliveryMethod: 'HOME_DELIVERY',
        serviceLevel: 'PREMIUM',
        baseFee: '35.00',
        perKgFee: '2.50',
        active: true,
      },
    ]);
  }

  const addedLocations =
    existingCountryRows.length === 0 ||
    dbRegions.length > beforeRegions.length ||
    dbCities.length > beforeCities.length ||
    dbAreas.length > beforeAreas.length;

  return {
    addedLocations,
    regionCount: dbRegions.length,
    cityCount: dbCities.length,
    areaCount: dbAreas.length,
  };
}

export async function seedStarterMarketplaceData() {
  if (seedInitialized) {
    return { seeded: false, message: 'Starter marketplace catalog is already initialized.' };
  }
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      // Always ensure platform settings row and all default categories exist (idempotent)
      await db
        .insert(platformSettings)
        .values({ id: 1, brandName: 'Dwadie', traderOrderFee: '3.00', billingDayOfMonth: 29, traderSubscriptionFee: '50.00', traderTrialDays: 7, gracePeriodDays: 3 })
        .onConflictDoNothing();

      await db
        .insert(categories)
        .values(DEFAULT_CATEGORIES)
        .onConflictDoNothing({ target: categories.slug });

      // Idempotently replace only old repeated fallback URLs so custom Head Admin images stay intact
      for (const item of REPEATED_CATEGORY_IMAGE_UPGRADES) {
        await db
          .update(categories)
          .set({ imageUrl: item.newUrl })
          .where(and(eq(categories.slug, item.slug), eq(categories.imageUrl, item.oldUrl)));
      }

      // Always ensure full Ghana hierarchy (all 16 regions, 92 towns/cities, 101 areas) exists idempotently
      const locResult = await seedFullGhanaLocationsIdempotent();

      seedInitialized = true;
      return {
        seeded: locResult.addedLocations,
        message: `Marketplace catalog ready (${locResult.regionCount} regions, ${locResult.cityCount} towns/cities, ${locResult.areaCount} areas, ${DEFAULT_CATEGORIES.length} default categories).`,
      };
    } finally {
      seedInFlight = null;
    }
  })();

  return seedInFlight;
}
