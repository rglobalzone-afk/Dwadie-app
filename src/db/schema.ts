import {
  pgTable,
  uuid,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  jsonb,
  doublePrecision,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// ── 1. Platform Configuration & Branding ─────────────────────────────────────
export const platformSettings = pgTable('platform_settings', {
  id: integer('id').primaryKey().default(1),
  brandName: text('brand_name').notNull().default('Dwadie'),
  tagline: text('tagline').notNull().default('Trade. Connect. Discover.'),
  currencyCode: text('currency_code').notNull().default('GHS'),
  currencySymbol: text('currency_symbol').notNull().default('GH₵'),
  customerActivationFee: numeric('customer_activation_fee', { precision: 10, scale: 2 }).notNull().default('5.00'),
  traderSubscriptionFee: numeric('trader_subscription_fee', { precision: 10, scale: 2 }).notNull().default('50.00'),
  traderDailyRate: numeric('trader_daily_rate', { precision: 10, scale: 2 }).notNull().default('5.00'),
  traderBillingMode: text('trader_billing_mode').notNull().default('DAILY'), // DAILY | WEEKLY
  traderWeeklyRate: numeric('trader_weekly_rate', { precision: 10, scale: 2 }).notNull().default('25.00'),
  dailyStreamingHours: integer('daily_streaming_hours').notNull().default(4),
  traderTrialDays: integer('trader_trial_days').notNull().default(7),
  traderOrderFee: numeric('trader_order_fee', { precision: 10, scale: 2 }).notNull().default('3.00'),
  khayaAssistanceFee: numeric('khaya_assistance_fee', { precision: 10, scale: 2 }).notNull().default('3.00'),
  productsHandlingFee: numeric('products_handling_fee', { precision: 10, scale: 2 }).notNull().default('2.00'),
  customerReferralReward: numeric('customer_referral_reward', { precision: 10, scale: 2 }).notNull().default('2.00'),
  traderReferralReward: numeric('trader_referral_reward', { precision: 10, scale: 2 }).notNull().default('10.00'),
  billingDayOfMonth: integer('billing_day_of_month').notNull().default(29),
  gracePeriodDays: integer('grace_period_days').notNull().default(3),
  weightDiscrepancyTolerancePct: numeric('weight_discrepancy_tolerance_pct', { precision: 5, scale: 2 }).notNull().default('5.00'),
  maxLiveSpeakers: integer('max_live_speakers').notNull().default(4),
  maxLiveParticipants: integer('max_live_participants').notNull().default(500),
  maxWaitingRequests: integer('max_waiting_requests').notNull().default(25),
  purchaseRequestExpiryMinutes: integer('purchase_request_expiry_minutes').notNull().default(15),
  standardMaxWaitMinutes: integer('standard_max_wait_minutes').notNull().default(180),
  standardMinLoadPct: integer('standard_min_load_pct').notNull().default(60),
  standardDispatchCutoff: text('standard_dispatch_cutoff').notNull().default('17:00'),
  premiumDispatchTargetMinutes: integer('premium_dispatch_target_minutes').notNull().default(45),
  // Configurable Voice, Streaming & Premium Trader Live limits & cost rates (no hardcoded prices/limits)
  premiumLiveEnabled: boolean('premium_live_enabled').notNull().default(true),
  premiumTraderDailyRate: numeric('premium_trader_daily_rate', { precision: 10, scale: 2 }).notNull().default('15.00'),
  premiumStreamingHours: integer('premium_streaming_hours').notNull().default(6),
  premiumSubscriptionDays: integer('premium_subscription_days').notNull().default(30),
  standardVoiceMaxParticipants: integer('standard_voice_max_participants').notNull().default(1),
  premiumVoiceMaxParticipants: integer('premium_voice_max_participants').notNull().default(5),
  premiumMaxConcurrentSpeakers: integer('premium_max_concurrent_speakers').notNull().default(3),
  standardVoiceMonthlyMinutes: integer('standard_voice_monthly_minutes').notNull().default(120),
  premiumVoiceMonthlyMinutes: integer('premium_voice_monthly_minutes').notNull().default(600),
  voiceIdleGraceSeconds: integer('voice_idle_grace_seconds').notNull().default(90),
  livekitRatePerParticipantMinUsd: numeric('livekit_rate_per_participant_min_usd', { precision: 10, scale: 5 }).notNull().default('0.00400'),
  cloudflareStreamRatePer1kMinUsd: numeric('cloudflare_stream_rate_per_1k_min_usd', { precision: 10, scale: 4 }).notNull().default('1.0000'),
  cloudflareStorageRatePer1kMinUsd: numeric('cloudflare_storage_rate_per_1k_min_usd', { precision: 10, scale: 4 }).notNull().default('5.0000'),
  usdToGhsRate: numeric('usd_to_ghs_rate', { precision: 10, scale: 4 }).notNull().default('15.5000'),
  // Head Admin SMS / WhatsApp OTP & Customer Activation Fee pause toggles (all default paused/off)
  smsOtpEnabled: boolean('sms_otp_enabled').notNull().default(false),
  whatsappOtpEnabled: boolean('whatsapp_otp_enabled').notNull().default(false),
  customerActivationFeeEnabled: boolean('customer_activation_fee_enabled').notNull().default(false),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 2. Dynamic Location Hierarchy (No hard-coded frontend locations) ─────────
export const countries = pgTable('countries', {
  id: uuid('id').defaultRandom().primaryKey(),
  code: text('code').notNull().unique(), // e.g., GH
  name: text('name').notNull(),
  currencyCode: text('currency_code').notNull().default('GHS'),
  phonePrefix: text('phone_prefix').notNull().default('+233'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const regions = pgTable('regions', {
  id: uuid('id').defaultRandom().primaryKey(),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  code: text('code').notNull(), // e.g., GA
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('regions_country_code_idx').on(t.countryId, t.code)]);

export const cities = pgTable('cities', {
  id: uuid('id').defaultRandom().primaryKey(),
  regionId: uuid('region_id').notNull().references(() => regions.id),
  code: text('code').notNull(), // e.g., ACC
  name: text('name').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('cities_region_code_idx').on(t.regionId, t.code)]);

export const areas = pgTable('areas', {
  id: uuid('id').defaultRandom().primaryKey(),
  cityId: uuid('city_id').notNull().references(() => cities.id),
  code: text('code').notNull(), // e.g., OSU
  name: text('name').notNull(),
  district: text('district').notNull().default(''),
  landmark: text('landmark').notNull().default(''),
  serviceZone: text('service_zone').notNull().default('ZONE-A'),
  deliveryPointEnabled: boolean('delivery_point_enabled').notNull().default(true),
  homeDeliveryEnabled: boolean('home_delivery_enabled').notNull().default(true),
  premiumDeliveryEnabled: boolean('premium_delivery_enabled').notNull().default(true),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('areas_city_code_idx').on(t.cityId, t.code)]);

// ── 3. Collection Centres & Delivery Points ──────────────────────────────────
export const collectionCentres = pgTable('collection_centres', {
  id: uuid('id').defaultRandom().primaryKey(),
  collectionCode: text('collection_code').notNull().unique(), // e.g., COL-GH-ACC-TUDU-001
  name: text('name').notNull(),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  regionId: uuid('region_id').notNull().references(() => regions.id),
  cityId: uuid('city_id').notNull().references(() => cities.id),
  areaId: uuid('area_id').notNull().references(() => areas.id),
  streetAddress: text('street_address').notNull(),
  gpsLat: doublePrecision('gps_lat'),
  gpsLng: doublePrecision('gps_lng'),
  operatingHours: text('operating_hours').notNull().default('07:00 - 19:00'),
  coverageAreaIds: jsonb('coverage_area_ids').$type<string[]>().notNull().default([]),
  capacityUnits: integer('capacity_units').notNull().default(500),
  currentLoadUnits: integer('current_load_units').notNull().default(0),
  contactPhone: text('contact_phone').notNull().default(''),
  cashCollectionEnabled: boolean('cash_collection_enabled').notNull().default(true),
  establishmentStatus: text('establishment_status').notNull().default('OPERATIONAL'), // PLANNING | ESTABLISHING | OPERATIONAL | PAUSED
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const deliveryPoints = pgTable('delivery_points', {
  id: uuid('id').defaultRandom().primaryKey(),
  deliveryCode: text('delivery_code').notNull().unique(), // e.g., DLV-GH-ACC-OSU-001
  name: text('name').notNull(),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  regionId: uuid('region_id').notNull().references(() => regions.id),
  cityId: uuid('city_id').notNull().references(() => cities.id),
  areaId: uuid('area_id').notNull().references(() => areas.id),
  district: text('district').notNull().default(''),
  landmark: text('landmark').notNull().default(''),
  streetAddress: text('street_address').notNull(),
  pickupInstructions: text('pickup_instructions').notNull().default('Present your pickup PIN and Market ID to staff.'),
  gpsLat: doublePrecision('gps_lat'),
  gpsLng: doublePrecision('gps_lng'),
  operatingHours: text('operating_hours').notNull().default('08:00 - 20:00'),
  coverageAreaIds: jsonb('coverage_area_ids').$type<string[]>().notNull().default([]),
  capacityUnits: integer('capacity_units').notNull().default(400),
  currentLoadUnits: integer('current_load_units').notNull().default(0),
  contactPhone: text('contact_phone').notNull().default(''),
  cashCollectionEnabled: boolean('cash_collection_enabled').notNull().default(true),
  establishmentStatus: text('establishment_status').notNull().default('OPERATIONAL'), // PLANNING | ESTABLISHING | OPERATIONAL | PAUSED
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 4. Delivery Pricing Rules ────────────────────────────────────────────────
export const deliveryPricingRules = pgTable('delivery_pricing_rules', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  cityId: uuid('city_id').references(() => cities.id),
  areaId: uuid('area_id').references(() => areas.id),
  deliveryMethod: text('delivery_method').notNull(), // DELIVERY_POINT | HOME_DELIVERY
  serviceLevel: text('service_level').notNull(), // STANDARD | PREMIUM
  baseFee: numeric('base_fee', { precision: 10, scale: 2 }).notNull(),
  perKgFee: numeric('per_kg_fee', { precision: 10, scale: 2 }).notNull().default('1.50'),
  sizeSurcharge: numeric('size_surcharge', { precision: 10, scale: 2 }).notNull().default('0.00'),
  promoFreeActive: boolean('promo_free_active').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 5. Users & Exactly Three Admin Roles ─────────────────────────────────────
export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  firebaseUid: text('firebase_uid').unique(),
  email: text('email').notNull().unique(),
  phone: text('phone'),
  whatsappNumber: text('whatsapp_number'),
  whatsappVerified: boolean('whatsapp_verified').notNull().default(false),
  whatsappVerifiedAt: timestamp('whatsapp_verified_at'),
  fullName: text('full_name').notNull(),
  avatarUrl: text('avatar_url'),
  // Roles: CUSTOMER | TRADER | MAIN_HEAD_ADMIN | REGIONAL_MANAGER | COLLECTION_POINT_ADMIN | DELIVERY_POINT_ADMIN
  role: text('role').notNull().default('CUSTOMER'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | SUSPENDED | PENDING
  passwordHash: text('password_hash'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Dedicated admin account directory with strict region / facility binding
export const adminAccounts = pgTable('admin_accounts', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  staffCode: text('staff_code').notNull().unique(), // e.g., STF-HEAD-001, RM-AH-001, STF-COL-001, STF-DLV-001
  adminRole: text('admin_role').notNull(), // MAIN_HEAD_ADMIN | REGIONAL_MANAGER | COLLECTION_POINT_ADMIN | DELIVERY_POINT_ADMIN
  assignedRegionId: uuid('assigned_region_id').references(() => regions.id), // for REGIONAL_MANAGER
  assignedFacilityType: text('assigned_facility_type'), // null | COLLECTION_CENTRE | DELIVERY_POINT
  assignedFacilityId: uuid('assigned_facility_id'), // references collectionCentres.id or deliveryPoints.id
  referralCode: text('referral_code').unique(), // unique manager growth referral code
  notes: text('notes').default(''),
  mfaRequired: boolean('mfa_required').notNull().default(true),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  lastLoginAt: timestamp('last_login_at'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Immutable ID sequence counter table so Market IDs are never duplicated or reused
export const idSequences = pgTable('id_sequences', {
  key: text('key').primaryKey(),
  currentValue: integer('current_value').notNull().default(0),
});

// ── 6. Customer Profiles ─────────────────────────────────────────────────────
export const customerProfiles = pgTable('customer_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  marketId: text('market_id').notNull().unique(), // Permanent, never changes on relocation: CN-001-03-AN
  countryId: uuid('country_id').references(() => countries.id),
  regionId: uuid('region_id').references(() => regions.id),
  cityId: uuid('city_id').references(() => cities.id),
  areaId: uuid('area_id').references(() => areas.id),
  streetAddress: text('street_address').default(''),
  ghanaPostGps: text('ghana_post_gps').default(''),
  gpsLat: doublePrecision('gps_lat'),
  gpsLng: doublePrecision('gps_lng'),
  defaultDeliveryPointId: uuid('default_delivery_point_id').references(() => deliveryPoints.id),
  locationCovered: boolean('location_covered').notNull().default(true),
  isActivated: boolean('is_activated').notNull().default(false),
  activationPaidAt: timestamp('activation_paid_at'),
  referralCode: text('referral_code').notNull().unique(),
  referredByCustomerId: uuid('referred_by_customer_id'),
  referredByManagerId: uuid('referred_by_manager_id').references(() => adminAccounts.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 7. Categories ────────────────────────────────────────────────────────────
export const categories = pgTable('categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').default(''),
  iconKey: text('icon_key').notNull().default('package'),
  imageUrl: text('image_url'),
  subcategories: jsonb('subcategories').$type<string[]>().notNull().default([]),
  sortOrder: integer('sort_order').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

// ── 8. Trader Profiles ───────────────────────────────────────────────────────
export const traderProfiles = pgTable('trader_profiles', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  marketId: text('market_id').notNull().unique(), // Permanent: TR-001-01-AG
  businessName: text('business_name').notNull(),
  description: text('description').default(''),
  logoUrl: text('logo_url'),
  bannerUrl: text('banner_url'),
  categoryId: uuid('category_id').references(() => categories.id),
  countryId: uuid('country_id').references(() => countries.id),
  regionId: uuid('region_id').references(() => regions.id),
  cityId: uuid('city_id').references(() => cities.id),
  areaId: uuid('area_id').references(() => areas.id),
  marketLocation: text('market_location').notNull().default(''), // e.g., Mokola
  marketCorner: text('market_corner').notNull().default(''), // e.g., Bookshop
  pickupTag: text('pickup_tag'), // Short per-location identity for Khaya Assistant, e.g., AB-01-MK
  businessAddress: text('business_address').notNull().default(''),
  operatingHours: text('operating_hours').notNull().default('07:00 - 18:00'),
  idDocumentRef: text('id_document_ref'),
  businessRegRef: text('business_reg_ref'),
  // PENDING_VERIFICATION | APPROVED | REJECTED | SUSPENDED
  verificationStatus: text('verification_status').notNull().default('PENDING_VERIFICATION'),
  rejectionReason: text('rejection_reason'),
  // PENDING | TRIAL | ACTIVE | PAYMENT_PENDING | OVERDUE | GRACE_PERIOD | SUSPENDED | CANCELLED | EXPIRED
  subscriptionStatus: text('subscription_status').notNull().default('PENDING'),
  trialEndsAt: timestamp('trial_ends_at'),
  subscriptionRenewsAt: timestamp('subscription_renews_at'),
  ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0.00'),
  completedSalesCount: integer('completed_sales_count').notNull().default(0),
  isOnline: boolean('is_online').notNull().default(false),
  isLive: boolean('is_live').notNull().default(false),
  // Premium Trader Live entitlement (validated server-side from verified subscription + admin overrides)
  premiumLiveEnabled: boolean('premium_live_enabled').notNull().default(false),
  premiumLiveSuspended: boolean('premium_live_suspended').notNull().default(false),
  premiumLiveExpiresAt: timestamp('premium_live_expires_at'),
  premiumVoiceCapacityOverride: integer('premium_voice_capacity_override'),
  customStreamingHoursOverride: integer('custom_streaming_hours_override'),
  referralCode: text('referral_code').notNull().unique(),
  referredByTraderId: uuid('referred_by_trader_id'),
  referredByManagerId: uuid('referred_by_manager_id').references(() => adminAccounts.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const traderFollows = pgTable('trader_follows', {
  id: uuid('id').defaultRandom().primaryKey(),
  customerId: uuid('customer_id').notNull().references(() => customerProfiles.id),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [uniqueIndex('trader_follows_unique_idx').on(t.customerId, t.traderId)]);

// ── 9. Products & Inventory ──────────────────────────────────────────────────
export const products = pgTable('products', {
  id: uuid('id').defaultRandom().primaryKey(),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  categoryId: uuid('category_id').references(() => categories.id),
  subcategory: text('subcategory'),
  name: text('name').notNull(),
  description: text('description').default(''),
  images: jsonb('images').$type<string[]>().notNull().default([]),
  price: numeric('price', { precision: 10, scale: 2 }).notNull(),
  unit: text('unit').notNull().default('basket'), // kg | g | bag | crate | basket | piece | bundle
  weightKg: numeric('weight_kg', { precision: 8, scale: 2 }).notNull().default('1.00'),
  packageSize: text('package_size').default('Standard'),
  condition: text('condition').default('Fresh'),
  brand: text('brand').default(''),
  listingType: text('listing_type').notNull().default('RETAIL'), // RETAIL | WHOLESALE | BOTH
  variations: jsonb('variations').$type<string[]>().notNull().default([]),
  stockQty: integer('stock_qty').notNull().default(0),
  reservedQty: integer('reserved_qty').notNull().default(0),
  available: boolean('available').notNull().default(true),
  isPopular: boolean('is_popular').notNull().default(false),
  isFeatured: boolean('is_featured').notNull().default(false),
  moderationStatus: text('moderation_status').notNull().default('APPROVED'), // APPROVED | PENDING | REJECTED | REMOVED
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 10. Live Video Shopping Rooms ────────────────────────────────────────────
export const liveSessions = pgTable('live_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  title: text('title').notNull(),
  announcement: text('announcement').default(''),
  pinnedAnnouncement: text('pinned_announcement').default(''),
  // HYBRID_CLOUDFLARE | LIVEKIT | SIGNALING_ONLY
  provider: text('provider').notNull().default('SIGNALING_ONLY'),
  // STANDARD | PREMIUM
  streamTier: text('stream_tier').notNull().default('STANDARD'),
  roomName: text('room_name').notNull().unique(),
  activeProductId: uuid('active_product_id').references(() => products.id),
  status: text('status').notNull().default('LIVE'), // SCHEDULED | LIVE | PAUSED | ENDED
  viewerCount: integer('viewer_count').notNull().default(0),
  registeredViewerCount: integer('registered_viewer_count').notNull().default(0),
  guestViewerCount: integer('guest_viewer_count').notNull().default(0),
  // Cloudflare Stream live input fields (stream key & RTMPS URL NEVER exposed to non-host clients)
  cloudflareLiveInputId: text('cloudflare_live_input_id'),
  cloudflareWhipUrl: text('cloudflare_whip_url'),
  cloudflareWhepUrl: text('cloudflare_whep_url'),
  cloudflareHlsUrl: text('cloudflare_hls_url'),
  cloudflareRtmpsUrl: text('cloudflare_rtmps_url'),
  cloudflareStreamKeyEnc: text('cloudflare_stream_key_enc'),
  recordingEnabled: boolean('recording_enabled').notNull().default(false),
  // LiveKit Egress & audio mixing state
  livekitEgressId: text('livekit_egress_id'),
  audioMixStatus: text('audio_mix_status').notNull().default('IDLE'), // IDLE | PRIVATE_ONLY | MIXING_PUBLIC | FAILED
  activeVoiceMode: text('active_voice_mode').notNull().default('PRIVATE'), // PRIVATE | PUBLIC
  voiceMaxParticipants: integer('voice_max_participants').notNull().default(1),
  streamDurationSeconds: integer('stream_duration_seconds').notNull().default(0),
  startedAt: timestamp('started_at').defaultNow(),
  endedAt: timestamp('ended_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
}, (t) => [index('live_sessions_trader_status_idx').on(t.traderId, t.status)]);

// ── 10b. Voice Requests Waiting Queue & Session Cost Tracking ────────────────
export const voiceRequests = pgTable('voice_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => liveSessions.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  marketId: text('market_id'),
  displayName: text('display_name').notNull(),
  // WAITING | APPROVED_PRIVATE | APPROVED_PUBLIC | DECLINED | CANCELLED | ENDED
  status: text('status').notNull().default('WAITING'),
  requestedMode: text('requested_mode').notNull().default('PRIVATE'), // PRIVATE | PUBLIC
  topic: text('topic').default(''),
  queuePosition: integer('queue_position').notNull().default(1),
  publicConsentConfirmedAt: timestamp('public_consent_confirmed_at'),
  handledByUserId: uuid('handled_by_user_id').references(() => users.id),
  declineReason: text('decline_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
}, (t) => [
  index('voice_requests_session_status_idx').on(t.sessionId, t.status),
  index('voice_requests_session_user_idx').on(t.sessionId, t.userId),
]);

export const voiceSessions = pgTable('voice_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => liveSessions.id),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  customerUserId: uuid('customer_user_id').notNull().references(() => users.id),
  customerMarketId: text('customer_market_id'),
  customerName: text('customer_name').notNull(),
  requestId: uuid('request_id').references(() => voiceRequests.id),
  mode: text('mode').notNull().default('PRIVATE'), // PRIVATE | PUBLIC
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | MUTED | RECONNECTING | ENDED
  isMuted: boolean('is_muted').notNull().default(true), // Trader strictly controls mic; never auto-activate
  privateSeconds: integer('private_seconds').notNull().default(0),
  publicSeconds: integer('public_seconds').notNull().default(0),
  totalSeconds: integer('total_seconds').notNull().default(0),
  lastModeSwitchAt: timestamp('last_mode_switch_at').defaultNow().notNull(),
  lastHeartbeatAt: timestamp('last_heartbeat_at').defaultNow().notNull(),
  disconnectedAt: timestamp('disconnected_at'),
  endedReason: text('ended_reason'), // TRADER_ENDED | TRADER_NEXT | CUSTOMER_LEFT | IDLE_TIMEOUT | BROADCAST_ENDED | ERROR
  reminderCount: integer('reminder_count').notNull().default(0),
  lastReminderAt: timestamp('last_reminder_at'),
  startedAt: timestamp('started_at').defaultNow().notNull(),
  endedAt: timestamp('ended_at'),
}, (t) => [
  index('voice_sessions_session_status_idx').on(t.sessionId, t.status),
  index('voice_sessions_trader_started_idx').on(t.traderId, t.startedAt),
]);

export const voiceUsageRecords = pgTable('voice_usage_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  monthKey: text('month_key').notNull(), // e.g., 2026-12
  privateMinutes: numeric('private_minutes', { precision: 12, scale: 2 }).notNull().default('0.00'),
  publicMinutes: numeric('public_minutes', { precision: 12, scale: 2 }).notNull().default('0.00'),
  totalMinutes: numeric('total_minutes', { precision: 12, scale: 2 }).notNull().default('0.00'),
  sessionCount: integer('session_count').notNull().default(0),
  cloudflareBroadcastMinutes: numeric('cloudflare_broadcast_minutes', { precision: 12, scale: 2 }).notNull().default('0.00'),
  cloudflareDeliveryMinutes: numeric('cloudflare_delivery_minutes', { precision: 12, scale: 2 }).notNull().default('0.00'),
  estimatedLivekitUsd: numeric('estimated_livekit_usd', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  estimatedCloudflareUsd: numeric('estimated_cloudflare_usd', { precision: 10, scale: 4 }).notNull().default('0.0000'),
  providerReportedLivekitUsd: numeric('provider_reported_livekit_usd', { precision: 10, scale: 4 }),
  providerReportedCloudflareUsd: numeric('provider_reported_cloudflare_usd', { precision: 10, scale: 4 }),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  uniqueIndex('voice_usage_trader_month_idx').on(t.traderId, t.monthKey),
  index('voice_usage_month_idx').on(t.monthKey),
]);

export const liveParticipants = pgTable('live_participants', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => liveSessions.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  marketId: text('market_id'),
  displayName: text('display_name').notNull(),
  role: text('role').notNull().default('VIEWER'), // HOST | VIEWER | SPEAKER
  handRaised: boolean('hand_raised').notNull().default(false),
  speakRequested: boolean('speak_requested').notNull().default(false),
  videoRequested: boolean('video_requested').notNull().default(false),
  bargainRequested: boolean('bargain_requested').notNull().default(false),
  canSpeak: boolean('can_speak').notNull().default(false),
  canVideo: boolean('can_video').notNull().default(false),
  isMuted: boolean('is_muted').notNull().default(true),
  isBlocked: boolean('is_blocked').notNull().default(false),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
  leftAt: timestamp('left_at'),
}, (t) => [uniqueIndex('live_participants_session_user_idx').on(t.sessionId, t.userId)]);

export const liveMessages = pgTable('live_messages', {
  id: uuid('id').defaultRandom().primaryKey(),
  sessionId: uuid('session_id').notNull().references(() => liveSessions.id),
  senderUserId: uuid('sender_user_id').notNull().references(() => users.id),
  senderName: text('sender_name').notNull(),
  senderRole: text('sender_role').notNull(), // TRADER | CUSTOMER
  senderMarketId: text('sender_market_id'),
  kind: text('kind').notNull().default('CHAT'), // CHAT | QUESTION | BARGAIN_OFFER | ANNOUNCEMENT | REACTION
  body: text('body').notNull(),
  isPrivateToHost: boolean('is_private_to_host').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 11. Purchase Requests (Trader → Customer Approval) ───────────────────────
export const purchaseRequests = pgTable('purchase_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  requestRef: text('request_ref').notNull().unique(),
  sessionId: uuid('session_id').references(() => liveSessions.id),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  customerId: uuid('customer_id').notNull().references(() => customerProfiles.id),
  customerMarketId: text('customer_market_id').notNull(),
  traderMarketId: text('trader_market_id').notNull(),
  productId: uuid('product_id').notNull().references(() => products.id),
  productName: text('product_name').notNull(),
  quantity: integer('quantity').notNull(),
  unit: text('unit').notNull(),
  declaredWeightKg: numeric('declared_weight_kg', { precision: 8, scale: 2 }).notNull().default('1.00'),
  agreedUnitPrice: numeric('agreed_unit_price', { precision: 10, scale: 2 }).notNull(),
  discountAmount: numeric('discount_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  notes: text('notes').default(''),
  status: text('status').notNull().default('AWAITING_CUSTOMER_APPROVAL'), // AWAITING_CUSTOMER_APPROVAL | ACCEPTED | REJECTED | EXPIRED | CLARIFICATION_REQUESTED
  idempotencyKey: text('idempotency_key').unique(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 12. Parent Orders & Trader Sub-Orders (Immutable Location Snapshots) ────
export const parentOrders = pgTable('parent_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  orderRef: text('order_ref').notNull().unique(), // e.g., ORD-2026-0001
  customerId: uuid('customer_id').notNull().references(() => customerProfiles.id),
  customerMarketId: text('customer_market_id').notNull(),
  deliveryMethod: text('delivery_method').notNull(), // DELIVERY_POINT | HOME_DELIVERY
  serviceLevel: text('service_level').notNull(), // STANDARD | PREMIUM
  // Historical snapshot — MUST NEVER change if customer later relocates!
  snapshotCountryName: text('snapshot_country_name').notNull(),
  snapshotRegionName: text('snapshot_region_name').notNull(),
  snapshotCityName: text('snapshot_city_name').notNull(),
  snapshotAreaName: text('snapshot_area_name').notNull(),
  snapshotStreetAddress: text('snapshot_street_address').notNull().default(''),
  snapshotGhanaPostGps: text('snapshot_ghana_post_gps').notNull().default(''),
  snapshotGpsLat: doublePrecision('snapshot_gps_lat'),
  snapshotGpsLng: doublePrecision('snapshot_gps_lng'),
  snapshotDeliveryPointId: uuid('snapshot_delivery_point_id').references(() => deliveryPoints.id),
  snapshotDeliveryCode: text('snapshot_delivery_code'),
  snapshotDeliveryPointName: text('snapshot_delivery_point_name'),
  snapshotDeliveryPointAddress: text('snapshot_delivery_point_address'),
  pickupPinHash: text('pickup_pin_hash').notNull(),
  pickupPinPreview: text('pickup_pin_preview').notNull(), // Visible only to owning customer
  subtotalAmount: numeric('subtotal_amount', { precision: 10, scale: 2 }).notNull(),
  deliveryFeeAmount: numeric('delivery_fee_amount', { precision: 10, scale: 2 }).notNull(),
  khayaAssistanceFee: numeric('khaya_assistance_fee', { precision: 10, scale: 2 }).notNull().default('0.00'),
  productsHandlingFee: numeric('products_handling_fee', { precision: 10, scale: 2 }).notNull().default('0.00'),
  serviceFeeTotal: numeric('service_fee_total', { precision: 10, scale: 2 }).notNull().default('0.00'),
  activationFeeAmount: numeric('activation_fee_amount', { precision: 10, scale: 2 }).notNull().default('0.00'),
  totalPayableAmount: numeric('total_payable_amount', { precision: 10, scale: 2 }).notNull(),
  pricingRuleSnapshot: jsonb('pricing_rule_snapshot').$type<Record<string, unknown>>(),
  status: text('status').notNull().default('AWAITING_PAYMENT'),
  paymentStatus: text('payment_status').notNull().default('UNPAID'), // UNPAID | PROCESSING | CONFIRMED | AWAITING_PROVIDER_CONFIG | FAILED | REFUNDED
  specialDeliveryRequired: boolean('special_delivery_required').notNull().default(false),
  specialDeliveryNote: text('special_delivery_note'),
  deliveryOtpConfirmedAt: timestamp('delivery_otp_confirmed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const traderSubOrders = pgTable('trader_sub_orders', {
  id: uuid('id').defaultRandom().primaryKey(),
  subOrderRef: text('sub_order_ref').notNull().unique(), // e.g., SUB-2026-0001-A
  parentOrderId: uuid('parent_order_id').notNull().references(() => parentOrders.id),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  traderMarketId: text('trader_market_id').notNull(),
  customerMarketId: text('customer_market_id').notNull(),
  purchaseRequestId: uuid('purchase_request_id').references(() => purchaseRequests.id),
  assignedCollectionCentreId: uuid('assigned_collection_centre_id').references(() => collectionCentres.id),
  snapshotCollectionCode: text('snapshot_collection_code'),
  snapshotCollectionName: text('snapshot_collection_name'),
  snapshotCollectionAddress: text('snapshot_collection_address'),
  needsAdminIntervention: boolean('needs_admin_intervention').notNull().default(false),
  grossAmount: numeric('gross_amount', { precision: 10, scale: 2 }).notNull(),
  platformOrderFee: numeric('platform_order_fee', { precision: 10, scale: 2 }).notNull().default('3.00'),
  netTraderEarnings: numeric('net_trader_earnings', { precision: 10, scale: 2 }).notNull(),
  // Earnings lifecycle: SALE_RECORDED | AWAITING_TRADER_DELIVERY | AWAITING_INSPECTION | INSPECTION_PASSED | DISCREPANCY_UNDER_REVIEW | VERIFIED_EARNINGS | SETTLEMENT_PENDING | PAID
  earningsStatus: text('earnings_status').notNull().default('SALE_RECORDED'),
  status: text('status').notNull().default('AWAITING_PAYMENT'),
  traderHandoverConfirmed: boolean('trader_handover_confirmed').notNull().default(false),
  traderHandoverConfirmedAt: timestamp('trader_handover_confirmed_at'),
  traderPaymentConfirmed: boolean('trader_payment_confirmed').notNull().default(false),
  traderPaymentConfirmedAt: timestamp('trader_payment_confirmed_at'),
  traderConfirmationNote: text('trader_confirmation_note'),
  collectionStatus: text('collection_status').notNull().default('PENDING'), // PENDING | COLLECTED | NOT_COLLECTED
  collectionConfirmedAt: timestamp('collection_confirmed_at'),
  collectionEvidenceUrl: text('collection_evidence_url'),
  collectionNotes: text('collection_notes'),
  collectionConfirmedByUserId: uuid('collection_confirmed_by_user_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [index('trader_sub_orders_parent_idx').on(t.parentOrderId), index('trader_sub_orders_trader_idx').on(t.traderId)]);

export const orderItems = pgTable('order_items', {
  id: uuid('id').defaultRandom().primaryKey(),
  subOrderId: uuid('sub_order_id').notNull().references(() => traderSubOrders.id),
  productId: uuid('product_id').notNull().references(() => products.id),
  productName: text('product_name').notNull(),
  unit: text('unit').notNull(),
  quantity: integer('quantity').notNull(),
  declaredWeightKg: numeric('declared_weight_kg', { precision: 8, scale: 2 }).notNull().default('1.00'),
  verifiedWeightKg: numeric('verified_weight_kg', { precision: 8, scale: 2 }),
  unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
  lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull(),
});

export const orderStatusEvents = pgTable('order_status_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  parentOrderId: uuid('parent_order_id').notNull().references(() => parentOrders.id),
  subOrderId: uuid('sub_order_id').references(() => traderSubOrders.id),
  customerMarketId: text('customer_market_id').notNull(),
  traderMarketId: text('trader_market_id'),
  actingUserId: uuid('acting_user_id'),
  actingRole: text('acting_role').notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  facilityCode: text('facility_code'),
  notes: text('notes').default(''),
  evidenceUrl: text('evidence_url'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 13. Payments, Financial Ledger, Settlements & Referrals ──────────────────
export const payments = pgTable('payments', {
  id: uuid('id').defaultRandom().primaryKey(),
  paymentRef: text('payment_ref').notNull().unique(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  parentOrderId: uuid('parent_order_id').references(() => parentOrders.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  purpose: text('purpose').notNull(), // ORDER_PAYMENT | CUSTOMER_ACTIVATION | TRADER_SUBSCRIPTION
  provider: text('provider').notNull().default('PAYSTACK_GH'),
  providerTransactionId: text('provider_transaction_id'),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  currencyCode: text('currency_code').notNull().default('GHS'),
  status: text('status').notNull().default('AWAITING_PROVIDER_CONFIG'), // PENDING | AWAITING_PROVIDER_CONFIG | CONFIRMED | FAILED | REFUND_PENDING | REFUNDED
  rawStatusNote: text('raw_status_note').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const ledgerEntries = pgTable('ledger_entries', {
  id: uuid('id').defaultRandom().primaryKey(),
  entryRef: text('entry_ref').notNull().unique(),
  // CUSTOMER_PAYMENT | TRADER_SALE | PLATFORM_FEE | DELIVERY_FEE | PROVIDER_CHARGE | REFUND | TRADER_EARNING | TRADER_SETTLEMENT | REFERRAL_REWARD | FACILITY_CASH
  category: text('category').notNull(),
  direction: text('direction').notNull(), // CREDIT | DEBIT
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  currencyCode: text('currency_code').notNull().default('GHS'),
  parentOrderId: uuid('parent_order_id').references(() => parentOrders.id),
  subOrderId: uuid('sub_order_id').references(() => traderSubOrders.id),
  traderId: uuid('trader_id').references(() => traderProfiles.id),
  customerId: uuid('customer_id').references(() => customerProfiles.id),
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const traderSettlements = pgTable('trader_settlements', {
  id: uuid('id').defaultRandom().primaryKey(),
  settlementRef: text('settlement_ref').notNull().unique(),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  amount: numeric('amount', { precision: 10, scale: 2 }).notNull(),
  method: text('method').notNull().default('MOMO'), // MOMO | BANK | OFFICE_CASH
  status: text('status').notNull().default('PENDING'), // PENDING | PAID | CANCELLED
  authorisedByUserId: uuid('authorised_by_user_id').references(() => users.id),
  receiptRef: text('receipt_ref'),
  notes: text('notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const referralRewards = pgTable('referral_rewards', {
  id: uuid('id').defaultRandom().primaryKey(),
  programType: text('program_type').notNull(), // CUSTOMER | TRADER
  referrerUserId: uuid('referrer_user_id').notNull().references(() => users.id),
  referredUserId: uuid('referred_user_id').notNull().references(() => users.id),
  rewardAmount: numeric('reward_amount', { precision: 10, scale: 2 }).notNull(),
  status: text('status').notNull().default('PENDING'), // PENDING | QUALIFIED | CREDITED | REVERSED
  qualifyingPaymentId: uuid('qualifying_payment_id').references(() => payments.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── 14. Collection Centre Inspections ────────────────────────────────────────
export const inspectionRecords = pgTable('inspection_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  subOrderId: uuid('sub_order_id').notNull().references(() => traderSubOrders.id),
  collectionCentreId: uuid('collection_centre_id').notNull().references(() => collectionCentres.id),
  inspectorUserId: uuid('inspector_user_id').notNull().references(() => users.id),
  declaredQty: integer('declared_qty').notNull(),
  actualQty: integer('actual_qty').notNull(),
  declaredWeightKg: numeric('declared_weight_kg', { precision: 8, scale: 2 }).notNull(),
  actualWeightKg: numeric('actual_weight_kg', { precision: 8, scale: 2 }).notNull(),
  condition: text('condition').notNull().default('GOOD'), // GOOD | MINOR_DAMAGE | DAMAGED | SPOILED
  discrepancyFlagged: boolean('discrepancy_flagged').notNull().default(false),
  decision: text('decision').notNull(), // ACCEPTED | REJECTED | REVIEW_REQUIRED
  notes: text('notes').default(''),
  evidenceUrls: jsonb('evidence_urls').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 15. Company-Owned Fleet, Dispatch & Real GPS Events ──────────────────────
export const vehicles = pgTable('vehicles', {
  id: uuid('id').defaultRandom().primaryKey(),
  vehicleCode: text('vehicle_code').notNull().unique(), // e.g., FLT-MOTO-001
  plateNumber: text('plate_number').notNull().unique(),
  vehicleType: text('vehicle_type').notNull(), // MOTORCYCLE | CAR | PICKUP | VAN
  carryingCapacityPackages: integer('carrying_capacity_packages').notNull().default(15),
  weightCapacityKg: numeric('weight_capacity_kg', { precision: 8, scale: 2 }).notNull().default('40.00'),
  assignedZone: text('assigned_zone').notNull().default('ZONE-A'),
  status: text('status').notNull().default('AVAILABLE'), // AVAILABLE | BUSY | UNDER_MAINTENANCE | OUT_OF_SERVICE
  fuelCostTotal: numeric('fuel_cost_total', { precision: 10, scale: 2 }).notNull().default('0.00'),
  maintenanceNotes: text('maintenance_notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const drivers = pgTable('drivers', {
  id: uuid('id').defaultRandom().primaryKey(),
  staffCode: text('staff_code').notNull().unique(), // e.g., RDR-001
  fullName: text('full_name').notNull(),
  phone: text('phone').notNull(),
  licenceNumber: text('licence_number').notNull(),
  assignedVehicleId: uuid('assigned_vehicle_id').references(() => vehicles.id),
  assignedZone: text('assigned_zone').notNull().default('ZONE-A'),
  availability: text('availability').notNull().default('AVAILABLE'), // AVAILABLE | ON_ROUTE | OFF_DUTY
  employmentStatus: text('employment_status').notNull().default('ACTIVE'),
  completedDeliveries: integer('completed_deliveries').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const dispatchBatches = pgTable('dispatch_batches', {
  id: uuid('id').defaultRandom().primaryKey(),
  batchCode: text('batch_code').notNull().unique(),
  serviceLevel: text('service_level').notNull(), // STANDARD | PREMIUM
  destinationZone: text('destination_zone').notNull(),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id),
  driverId: uuid('driver_id').references(() => drivers.id),
  status: text('status').notNull().default('OPEN'), // OPEN | DISPATCHED | IN_TRANSIT | COMPLETED
  maxWaitDeadlineAt: timestamp('max_wait_deadline_at'),
  dispatchedAt: timestamp('dispatched_at'),
  completedAt: timestamp('completed_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const deliveryJobs = pgTable('delivery_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  jobCode: text('job_code').notNull().unique(),
  batchId: uuid('batch_id').references(() => dispatchBatches.id),
  subOrderId: uuid('sub_order_id').notNull().references(() => traderSubOrders.id),
  parentOrderId: uuid('parent_order_id').notNull().references(() => parentOrders.id),
  originCollectionCentreId: uuid('origin_collection_centre_id').references(() => collectionCentres.id),
  destinationDeliveryPointId: uuid('destination_delivery_point_id').references(() => deliveryPoints.id),
  deliveryMethod: text('delivery_method').notNull(), // DELIVERY_POINT | HOME_DELIVERY
  serviceLevel: text('service_level').notNull(), // STANDARD | PREMIUM
  driverId: uuid('driver_id').references(() => drivers.id),
  vehicleId: uuid('vehicle_id').references(() => vehicles.id),
  status: text('status').notNull().default('AWAITING_FLEET_COLLECTION'), // AWAITING_FLEET_COLLECTION | ASSIGNED | IN_TRANSIT | ARRIVED_AT_DELIVERY_POINT | OUT_FOR_HOME_DELIVERY | COMPLETED | FAILED
  failureReason: text('failure_reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const gpsEvents = pgTable('gps_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  vehicleId: uuid('vehicle_id').notNull().references(() => vehicles.id),
  driverId: uuid('driver_id').references(() => drivers.id),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  speedKmh: doublePrecision('speed_kmh'),
  heading: doublePrecision('heading'),
  consentVerified: boolean('consent_verified').notNull().default(true),
  recordedAt: timestamp('recorded_at').defaultNow().notNull(),
});

export const proofOfDelivery = pgTable('proof_of_delivery', {
  id: uuid('id').defaultRandom().primaryKey(),
  parentOrderId: uuid('parent_order_id').notNull().references(() => parentOrders.id),
  subOrderId: uuid('sub_order_id').references(() => traderSubOrders.id),
  deliveryPointId: uuid('delivery_point_id').references(() => deliveryPoints.id),
  releasedByUserId: uuid('released_by_user_id').notNull().references(() => users.id),
  recipientName: text('recipient_name').notNull(),
  pinVerified: boolean('pin_verified').notNull().default(false),
  signatureText: text('signature_text'),
  photoEvidenceUrl: text('photo_evidence_url'),
  cashCollectedAmount: numeric('cash_collected_amount', { precision: 10, scale: 2 }).default('0.00'),
  notes: text('notes').default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── 16. Reviews, Disputes, Notifications & Immutable Audit Log ───────────────
export const reviews = pgTable('reviews', {
  id: uuid('id').defaultRandom().primaryKey(),
  traderId: uuid('trader_id').notNull().references(() => traderProfiles.id),
  customerId: uuid('customer_id').notNull().references(() => customerProfiles.id),
  parentOrderId: uuid('parent_order_id').references(() => parentOrders.id),
  rating: integer('rating').notNull(),
  comment: text('comment').default(''),
  verifiedPurchase: boolean('verified_purchase').notNull().default(true),
  traderResponse: text('trader_response'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const disputes = pgTable('disputes', {
  id: uuid('id').defaultRandom().primaryKey(),
  disputeRef: text('dispute_ref').notNull().unique(),
  parentOrderId: uuid('parent_order_id').notNull().references(() => parentOrders.id),
  subOrderId: uuid('sub_order_id').references(() => traderSubOrders.id),
  openedByUserId: uuid('opened_by_user_id').notNull().references(() => users.id),
  category: text('category').notNull(), // WRONG_PRODUCT | MISSING_QTY | DAMAGED | POOR_QUALITY | WEIGHT_ERROR | NON_DELIVERY | OTHER
  description: text('description').notNull(),
  traderResponse: text('trader_response'),
  status: text('status').notNull().default('OPEN'), // OPEN | UNDER_REVIEW | RESOLVED_REFUND | RESOLVED_RELEASE | DISMISSED
  resolutionNotes: text('resolution_notes'),
  resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const notifications = pgTable('notifications', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  title: text('title').notNull(),
  message: text('message').notNull(),
  channel: text('channel').notNull().default('IN_APP'), // IN_APP | SMS | EMAIL | PUSH
  linkPath: text('link_path'),
  read: boolean('read').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditEvents = pgTable('audit_events', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id'),
  actorEmail: text('actor_email'),
  actorRole: text('actor_role').notNull(),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  facilityCode: text('facility_code'),
  previousValue: jsonb('previous_value').$type<Record<string, unknown>>(),
  newValue: jsonb('new_value').$type<Record<string, unknown>>(),
  reason: text('reason'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ── Verification Codes (WhatsApp number confirmation via Novu) ──
export const verificationCodes = pgTable('verification_codes', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id').notNull().references(() => users.id),
  channel: text('channel').notNull().default('WHATSAPP_NOVU'),
  targetPhone: text('target_phone').notNull(),
  targetEmail: text('target_email').notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
// ── Product Reports (Moderation Queue) ──
export const productReports = pgTable('product_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  productId: uuid('product_id').notNull().references(() => products.id),
  reporterUserId: uuid('reporter_user_id').references(() => users.id),
  reason: text('reason').notNull(), // FAKE_PRODUCT | WRONG_PRICE | PROHIBITED | MISLEADING | SPAM | OTHER
  details: text('details').default(''),
  status: text('status').notNull().default('OPEN'), // OPEN | UNDER_REVIEW | RESOLVED | DISMISSED
  resolutionNotes: text('resolution_notes'),
  resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// ── Physical Cash Deposit Requests (5-Stage Controlled Approval Workflow) ────
export const cashDepositRequests = pgTable('cash_deposit_requests', {
  id: uuid('id').defaultRandom().primaryKey(),
  requestRef: text('request_ref').notNull().unique(), // e.g., DEP-2026-000101
  accountType: text('account_type').notNull(), // CUSTOMER | TRADER
  userId: uuid('user_id').notNull().references(() => users.id),
  customerId: uuid('customer_id').references(() => customerProfiles.id),
  traderId: uuid('trader_id').references(() => traderProfiles.id),
  regionId: uuid('region_id').notNull().references(() => regions.id),
  facilityType: text('facility_type').notNull(), // DELIVERY_POINT | COLLECTION_CENTRE
  facilityId: uuid('facility_id').notNull(),
  facilityName: text('facility_name').notNull(),
  facilityCode: text('facility_code').notNull(),
  requestedAmount: numeric('requested_amount', { precision: 12, scale: 2 }).notNull(),
  actualAmountReceived: numeric('actual_amount_received', { precision: 12, scale: 2 }),
  discrepancyFlagged: boolean('discrepancy_flagged').notNull().default(false),
  // PENDING_CASH_COLLECTION | CASH_RECEIVED_AWAITING_APPROVAL | APPROVED | REJECTED | CANCELLED
  status: text('status').notNull().default('PENDING_CASH_COLLECTION'),
  customerNote: text('customer_note').default(''),
  collectionNote: text('collection_note').default(''),
  collectionRef: text('collection_ref').default(''),
  confirmedByUserId: uuid('confirmed_by_user_id').references(() => users.id),
  confirmedByStaffCode: text('confirmed_by_staff_code'),
  confirmedByName: text('confirmed_by_name'),
  confirmedAt: timestamp('confirmed_at'),
  decidedByUserId: uuid('decided_by_user_id').references(() => users.id),
  decidedByStaffCode: text('decided_by_staff_code'),
  decidedByName: text('decided_by_name'),
  decidedByRole: text('decided_by_role'), // MAIN_HEAD_ADMIN | REGIONAL_MANAGER
  decidedAt: timestamp('decided_at'),
  rejectionReason: text('rejection_reason'),
  refundReconciliationStatus: text('refund_reconciliation_status').notNull().default('NONE'), // NONE | PENDING_RETURN | RETURNED
  refundReconciledAt: timestamp('refund_reconciled_at'),
  refundReconciledNote: text('refund_reconciled_note'),
  ledgerEntryId: uuid('ledger_entry_id').references(() => ledgerEntries.id),
  walletTransactionRef: text('wallet_transaction_ref'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (t) => [
  index('cash_deposit_region_status_idx').on(t.regionId, t.status),
  index('cash_deposit_facility_idx').on(t.facilityType, t.facilityId),
  index('cash_deposit_user_idx').on(t.userId),
]);

// ── Regional Manager Operational Issue Reports ───────────────────────────────
export const regionalIssueReports = pgTable('regional_issue_reports', {
  id: uuid('id').defaultRandom().primaryKey(),
  reportRef: text('report_ref').notNull().unique(), // e.g., ISS-2026-00001
  regionId: uuid('region_id').notNull().references(() => regions.id),
  reportedByUserId: uuid('reported_by_user_id').notNull().references(() => users.id),
  reportedByStaffCode: text('reported_by_staff_code').notNull(),
  facilityType: text('facility_type').notNull().default('REGION'), // DELIVERY_POINT | COLLECTION_CENTRE | REGION
  facilityId: uuid('facility_id'),
  facilityName: text('facility_name').default(''),
  title: text('title').notNull(),
  description: text('description').notNull(),
  priority: text('priority').notNull().default('MEDIUM'), // LOW | MEDIUM | HIGH | URGENT
  status: text('status').notNull().default('OPEN'), // OPEN | IN_REVIEW | RESOLVED
  resolutionNotes: text('resolution_notes'),
  resolvedByUserId: uuid('resolved_by_user_id').references(() => users.id),
  resolvedAt: timestamp('resolved_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});
