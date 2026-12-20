export interface PlatformSettings {
  id: number;
  brandName: string;
  tagline: string;
  currencyCode: string;
  currencySymbol: string;
  customerActivationFee: string;
  traderSubscriptionFee: string;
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
  role: 'CUSTOMER' | 'TRADER' | 'MAIN_HEAD_ADMIN' | 'COLLECTION_POINT_ADMIN' | 'DELIVERY_POINT_ADMIN';
  status: string;
  unreadNotifications?: number;
  adminAccount: {
    id: string;
    staffCode: string;
    adminRole: string;
    assignedFacilityType: string | null;
    assignedFacilityId: string | null;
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
    isLive: boolean;
  } | null;
}

export interface CategoryRecord {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  iconKey: string;
  subcategories: string[];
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
  areaName?: string;
  businessAddress: string;
  operatingHours: string;
  verificationStatus: string;
  subscriptionStatus: string;
  trialEndsAt?: string | null;
  subscriptionRenewsAt?: string | null;
  subscriptionState?: TraderSubscriptionState;
  ratingAvg: string;
  completedSalesCount: number;
  isOnline: boolean;
  isLive: boolean;
  referralCode: string;
}

export interface TraderSubscriptionState {
  phase: 'PENDING_APPROVAL' | 'TRIAL' | 'ACTIVE' | 'DUE_REMINDER' | 'GRACE_PERIOD' | 'RESTRICTED';
  canCommunicate: boolean;
  isRestricted: boolean;
  showMonthlyReminder: boolean;
  inGracePeriod: boolean;
  monthlyFee: string;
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
  name: string;
  description: string | null;
  images: string[];
  price: string;
  unit: string;
  weightKg: string;
  packageSize: string | null;
  condition: string | null;
  stockQty: number;
  reservedQty: number;
  available: boolean;
  isPopular: boolean;
  traderName?: string;
  traderMarketId?: string;
  traderLive?: boolean;
  traderRestricted?: boolean;
}

export interface LiveSessionRecord {
  id: string;
  traderId: string;
  title: string;
  announcement: string | null;
  provider: string;
  roomName: string;
  activeProductId: string | null;
  status: string;
  viewerCount: number;
  startedAt: string | null;
  trader?: TraderRecord | null;
}
