export interface PlatformSettings {
  id: number;
  brandName: string;
  tagline: string;
  currencyCode: string;
  currencySymbol: string;
  customerActivationFee: string;
  traderSubscriptionFee: string;
  traderDailyRate?: string;
  traderBillingMode?: 'DAILY' | 'WEEKLY';
  traderWeeklyRate?: string;
  dailyStreamingHours?: number;
  traderTrialDays: number;
  traderOrderFee: string;
  khayaAssistanceFee?: string;
  productsHandlingFee?: string;
  customerReferralReward: string;
  traderReferralReward: string;
  billingDayOfMonth: number;
  gracePeriodDays: number;
  weightDiscrepancyTolerancePct: string;
  maxLiveSpeakers: number;
  maxLiveParticipants: number;
  maxWaitingRequests: number;
  purchaseRequestExpiryMinutes: number;
  standardMaxWaitMinutes: number;
  standardMinLoadPct: number;
  standardDispatchCutoff: string;
  premiumDispatchTargetMinutes: number;
  premiumLiveEnabled?: boolean;
  premiumTraderDailyRate?: string;
  premiumStreamingHours?: number;
  premiumSubscriptionDays?: number;
  standardVoiceMaxParticipants?: number;
  premiumVoiceMaxParticipants?: number;
  premiumMaxConcurrentSpeakers?: number;
  standardVoiceMonthlyMinutes?: number;
  premiumVoiceMonthlyMinutes?: number;
  voiceIdleGraceSeconds?: number;
  livekitRatePerParticipantMinUsd?: string;
  cloudflareStreamRatePer1kMinUsd?: string;
  cloudflareStorageRatePer1kMinUsd?: string;
  usdToGhsRate?: string;
  smsOtpEnabled?: boolean;
  whatsappOtpEnabled?: boolean;
  otpVerificationRequired?: boolean;
  customerActivationFeeEnabled?: boolean;
  customerCare?: CustomerCareContact;
}

export interface CustomerCareContact {
  whatsapp: string;
  phone: string;
  email: string;
  officeAddress: string;
  officeHours: string;
  updatedAt: string | null;
  updatedByEmail?: string | null;
}

export interface LocationTree {
  countries: Array<{ id: string; code: string; name: string; currencyCode: string; phonePrefix: string; active: boolean }>;
  regions: Array<{ id: string; countryId: string; code: string; name: string; active: boolean }>;
  cities: Array<{ id: string; regionId: string; code: string; name: string; active: boolean }>;
  areas: Array<{ id: string; cityId: string; code: string; name: string; district?: string; landmark?: string; serviceZone: string; deliveryPointEnabled: boolean; homeDeliveryEnabled: boolean; premiumDeliveryEnabled: boolean; active: boolean }>;
  deliveryPoints: Array<FacilityRecord>;
  collectionCentres: Array<FacilityRecord>;
}

export interface FacilityRecord {
  id: string;
  name: string;
  collectionCode?: string;
  deliveryCode?: string;
  countryId: string;
  regionId: string;
  cityId: string;
  areaId: string;
  district?: string;
  landmark?: string;
  streetAddress: string;
  operatingHours: string;
  pickupInstructions?: string;
  capacityUnits: number;
  currentLoadUnits: number;
  active: boolean;
}

export interface AuthUser {
  userId: string;
  email: string;
  fullName: string;
  phone: string | null;
  whatsappNumber?: string | null;
  whatsappVerified?: boolean;
  avatarUrl: string | null;
  role: 'CUSTOMER' | 'TRADER' | 'MAIN_HEAD_ADMIN' | 'REGIONAL_MANAGER' | 'COLLECTION_POINT_ADMIN' | 'DELIVERY_POINT_ADMIN';
  status: string;
  unreadNotifications?: number;
  adminAccount: {
    id: string;
    staffCode: string;
    adminRole: string;
    assignedRegionId?: string | null;
    assignedRegionName?: string | null;
    assignedFacilityType: string | null;
    assignedFacilityId: string | null;
    referralCode?: string | null;
    active: boolean;
  } | null;
  assignedFacility?: (FacilityRecord & { kind: 'COLLECTION_CENTRE' | 'DELIVERY_POINT' }) | null;
  defaultDeliveryPoint?: FacilityRecord | null;
  customerProfile: {
    id: string;
    marketId: string;
    countryId: string | null;
    regionId: string | null;
    cityId: string | null;
    areaId: string | null;
    streetAddress: string | null;
    ghanaPostGps?: string | null;
    gpsLat?: number | null;
    gpsLng?: number | null;
    defaultDeliveryPointId: string | null;
    locationCovered: boolean;
    isActivated: boolean;
    walletBalance?: string;
    referralCode: string;
  } | null;
  traderProfile: {
    id: string;
    marketId: string;
    pickupTag?: string | null;
    marketLocation?: string;
    marketCorner?: string;
    businessName: string;
    verificationStatus: string;
    subscriptionStatus: string;
    trialEndsAt: string | null;
    referralCode: string;
    walletBalance?: string;
    isLive: boolean;
    premiumLiveEnabled?: boolean;
    premiumLiveSuspended?: boolean;
    premiumLiveExpiresAt?: string | null;
    premiumVoiceCapacityOverride?: number | null;
  } | null;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  iconKey: string;
  imageUrl?: string | null;
  subcategories: string[];
  sortOrder?: number;
  active?: boolean;
  productCount?: number;
  traderCount?: number;
  liveTraderCount?: number;
  otherRegionsLiveTraderCount?: number;
  liveTraders?: Array<{
    id: string;
    businessName: string;
    liveSessionId: string;
    liveSessionTitle: string | null;
    liveViewerCount: number;
    cityName: string;
    regionName: string;
  }>;
}

export interface ShopLocation {
  regionId: string | null;
  regionName: string | null;
  cityId: string | null;
  cityName: string | null;
  areaId?: string | null;
  areaName?: string | null;
  scope: 'location' | 'all';
}

export interface TraderRecord {
  id: string;
  userId: string;
  marketId: string;
  pickupTag?: string | null;
  marketLocation?: string;
  marketCorner?: string;
  businessName: string;
  description: string | null;
  logoUrl: string | null;
  bannerUrl: string | null;
  categoryId?: string | null;
  categoryName?: string | null;
  regionId?: string | null;
  regionName?: string | null;
  cityId?: string | null;
  cityName?: string | null;
  areaId?: string | null;
  areaName?: string;
  productCount?: number;
  businessAddress: string;
  operatingHours: string;
  verificationStatus: string;
  subscriptionStatus: string;
  trialEndsAt?: string | null;
  subscriptionRenewsAt?: string | null;
  subscriptionState?: TraderSubscriptionState;
  ratingAvg: string;
  completedSalesCount: number;
  ownerName?: string | null;
  ownerEmail?: string | null;
  ownerPhone?: string | null;
  createdAt?: string | null;
  isOnline: boolean;
  isLive: boolean;
  liveSessionId?: string | null;
  liveSessionTitle?: string | null;
  liveViewerCount?: number;
  referralCode: string;
}

export interface TraderSubscriptionState {
  phase: 'PENDING_APPROVAL' | 'TRIAL' | 'ACTIVE' | 'DUE_REMINDER' | 'GRACE_PERIOD' | 'RESTRICTED';
  canCommunicate: boolean;
  isRestricted: boolean;
  showMonthlyReminder: boolean;
  inGracePeriod: boolean;
  monthlyFee: string;
  dailyRate?: string;
  billingMode?: 'DAILY' | 'WEEKLY';
  weeklyRate?: string;
  dailyStreamingHours?: number;
  streamingMinutesUsedToday?: number;
  streamingMinutesRemainingToday?: number;
  streamingLimitReached?: boolean;
  trialDays: number;
  billingReminderDay: number;
  gracePeriodDays: number;
  daysLeftInTrial: number;
  graceDaysRemaining: number;
  dueAt: string | null;
  graceEndsAt: string | null;
  paidThroughAt: string | null;
  customerFacingLabel: string | null;
  bannerMessage: string | null;
}

export interface SponsorAdRecord {
  id: string;
  sponsorName: string;
  title: string;
  subtitle: string;
  badgeLabel: string;
  imageUrl: string | null;
  ctaLabel: string;
  targetUrl: string | null;
  liveSessionId: string | null;
  isLive: boolean;
  active: boolean;
  priority: number;
  updatedAt: string;
}

export interface ProductRecord {
  id: string;
  traderId: string;
  categoryId: string | null;
  categoryName?: string | null;
  subcategory?: string | null;
  name: string;
  description: string | null;
  images: string[];
  price: string;
  unit: string;
  weightKg: string;
  packageSize: string | null;
  condition: string | null;
  brand?: string | null;
  listingType?: 'RETAIL' | 'WHOLESALE' | 'BOTH' | string;
  variations?: string[];
  stockQty: number;
  reservedQty: number;
  available: boolean;
  isPopular: boolean;
  isFeatured?: boolean;
  moderationStatus?: string;
  createdAt?: string;
  traderName?: string;
  traderMarketId?: string;
  traderLogoUrl?: string | null;
  traderLive?: boolean;
  traderIsLive?: boolean;
  traderOnline?: boolean;
  traderRestricted?: boolean;
  traderOperatingHours?: string | null;
  traderMarketLocation?: string | null;
  traderRatingAvg?: string | null;
  liveSessionId?: string | null;
  regionId?: string | null;
  regionName?: string | null;
  cityId?: string | null;
  cityName?: string | null;
  areaId?: string | null;
  areaName?: string | null;
}

export interface ProductReportRecord {
  id: string;
  productId: string;
  productName?: string | null;
  traderName?: string | null;
  reporterUserId?: string | null;
  reporterEmail?: string | null;
  reason: string;
  details: string | null;
  status: string;
  resolutionNotes?: string | null;
  createdAt: string;
}

export interface LiveSessionRecord {
  id: string;
  traderId: string;
  title: string;
  announcement: string | null;
  pinnedAnnouncement?: string | null;
  provider: string;
  streamTier?: 'STANDARD' | 'PREMIUM' | string;
  roomName: string;
  activeProductId: string | null;
  status: string;
  viewerCount: number;
  registeredViewerCount?: number;
  guestViewerCount?: number;
  cloudflareLiveInputId?: string | null;
  cloudflareHlsUrl?: string | null;
  cloudflareWhepUrl?: string | null;
  cloudflareWhipUrl?: string | null;
  recordingEnabled?: boolean;
  audioMixStatus?: 'IDLE' | 'PRIVATE_ONLY' | 'MIXING_PUBLIC' | 'FAILED' | string;
  activeVoiceMode?: 'PRIVATE' | 'PUBLIC' | string;
  voiceMaxParticipants?: number;
  startedAt: string | null;
  trader?: TraderRecord | null;
}

export interface VoiceRequestRecord {
  id: string;
  sessionId: string;
  userId: string;
  marketId: string | null;
  displayName: string;
  status: 'WAITING' | 'APPROVED_PRIVATE' | 'APPROVED_PUBLIC' | 'DECLINED' | 'CANCELLED' | 'ENDED';
  requestedMode: 'PRIVATE' | 'PUBLIC';
  topic: string | null;
  queuePosition: number;
  publicConsentConfirmedAt: string | null;
  declineReason: string | null;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
}

export interface VoiceSessionRecord {
  id: string;
  sessionId: string;
  traderId: string;
  customerUserId: string;
  customerMarketId: string | null;
  customerName: string;
  requestId: string | null;
  mode: 'PRIVATE' | 'PUBLIC';
  status: 'ACTIVE' | 'MUTED' | 'RECONNECTING' | 'ENDED';
  isMuted: boolean;
  privateSeconds: number;
  publicSeconds: number;
  totalSeconds: number;
  lastModeSwitchAt: string;
  lastHeartbeatAt: string;
  disconnectedAt: string | null;
  endedReason: string | null;
  reminderCount: number;
  lastReminderAt: string | null;
  startedAt: string;
  endedAt: string | null;
}

export interface TraderVoiceEntitlement {
  tier: 'STANDARD' | 'PREMIUM';
  premiumEligible: boolean;
  premiumSuspended: boolean;
  premiumExpiresAt: string | null;
  maxVoiceParticipants: number;
  maxConcurrentSpeakers: number;
  monthlyVoiceMinuteAllowance: number;
  premiumDailyRate: string;
  premiumStreamingHours?: number;
  premiumSubscriptionDays: number;
  standardDailyRate?: string;
  standardStreamingHours?: number;
  effectiveDailyStreamingHours?: number;
  customStreamingHoursOverride?: number | null;
  voiceIdleGraceSeconds: number;
}

export interface HybridStreamingStatus {
  mode: 'HYBRID_CLOUDFLARE' | 'LIVEKIT_FALLBACK' | 'SIGNALING_ONLY' | string;
  cloudflare: {
    configured: boolean;
    signedPlaybackConfigured: boolean;
    requireSignedUrls: boolean;
    customerSubdomain: string | null;
    missingEnv: string[];
    note: string;
  };
  livekit: {
    configured: boolean;
    url: string | null;
    missingEnv: string[];
  };
  note: string;
}
