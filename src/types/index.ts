import type { BrandConfig } from '../config/brand.ts';
import type {
  CreatorPayPalHostedConfig,
  CreatorSocialLinks,
  CustomCategoryOverride,
  StaffPermissions,
} from '../db/schema.ts';
import type { ResolvedPayPalHostedConfig } from '../utils/paymentRecovery.ts';

export type {
  BrandConfig,
  CreatorPayPalHostedConfig,
  CreatorSocialLinks,
  CustomCategoryOverride,
  ResolvedPayPalHostedConfig,
  StaffPermissions,
};

export interface CreatorImageDTO {
  id: number;
  creatorId: number;
  url: string;
  altText: string;
  isPrimary: boolean;
  displayOrder: number;
  mimeType: string;
  sizeBytes: number;
}

export interface AppreciationCategoryDTO {
  id: number;
  name: string;
  slug: string;
  description: string;
  iconKey: string;
  suggestedAmountMajor: number;
  defaultCurrency: string;
  displayOrder: number;
  isActive: boolean;
}

export interface PublicProviderDTO {
  code: 'paystack' | 'paypal' | 'paypal_hosted';
  displayName: string;
  mode: string;
  verificationModel: string;
  channels: string[];
  temporarilyUnavailable?: boolean;
  unavailableReason?: string;
  hostedConfig?: ResolvedPayPalHostedConfig;
}

export interface TelegramPublicDiscoveryDTO {
  configured: boolean;
  botUsername: string | null;
  botUrl: string | null;
}

export interface SupportedCurrencyDTO {
  id: number;
  code: string;
  providerCode: string;
  name: string;
  symbol: string;
  minorUnitDecimals: number;
  minAmountMajor: number;
  maxAmountMajor: number;
  processingCurrency: string;
  settlementCurrency: string;
  isEnabled: boolean;
  displayOrder: number;
}

export interface PublicCreatorSummary {
  id: number;
  name: string;
  slug: string;
  shortIntro: string;
  primaryImage: CreatorImageDTO | null;
}

export interface PublicCreatorPageData {
  creator: {
    id: number;
    name: string;
    slug: string;
    shortIntro: string;
    bio: string;
    welcomeMessage: string;
    preferredWording: string;
    suggestedAmounts: Record<string, number[]> | null;
    customCategories: CustomCategoryOverride[] | null;
    socialLinks: CreatorSocialLinks;
    status: 'active' | 'inactive' | 'archived';
  };
  images: CreatorImageDTO[];
  categories: AppreciationCategoryDTO[];
  providers: PublicProviderDTO[];
  currencies: SupportedCurrencyDTO[];
  brand: BrandConfig;
}

export interface AuthActorDTO {
  uid: string;
  email: string;
  displayName: string;
  role: 'owner' | 'staff';
  permissions: StaffPermissions;
}

export interface AdminCreatorDTO {
  id: number;
  name: string;
  slug: string;
  shortIntro: string;
  bio: string;
  welcomeMessage: string;
  preferredWording: string;
  suggestedAmountsJson: Record<string, number[]> | null;
  customCategoriesJson: CustomCategoryOverride[] | null;
  socialLinksJson: CreatorSocialLinks;
  paypalHostedConfigJson?: CreatorPayPalHostedConfig | null;
  status: 'active' | 'inactive' | 'archived';
  deletedAt: string | null;
  createdByEmail: string;
  createdAt: string;
  updatedAt: string;
  images: CreatorImageDTO[];
  stats?: {
    totalTransactions: number;
    successfulTips: number;
    attributedTotalsByCurrencyMinor: Record<string, number>;
    currenciesUsed: string[];
    mostRecentTransactionAt: string | null;
  };
}

export interface CurrencyTotalsDTO {
  grossMinor: number;
  feesMinor: number;
  netMinor: number;
  count: number;
  averageMinor?: number;
}

export interface RevenueTimeSeriesPointDTO {
  bucket: string;
  label: string;
  byCurrency: Record<string, { grossMinor: number; count: number }>;
}

export interface ProviderPerformanceDTO {
  providerCode: 'paystack' | 'paypal' | 'paypal_hosted';
  displayName: string;
  verifiedCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  volumeByCurrency: Record<string, CurrencyTotalsDTO>;
}

export interface RecentActivityItemDTO {
  id: string;
  type:
    | 'tip_verified'
    | 'tip_pending'
    | 'tip_failed'
    | 'tip_refunded'
    | 'webhook_failed'
    | 'tip_created';
  title: string;
  subtitle: string;
  timestamp: string;
  transactionReference: string | null;
  providerCode: string;
  amountMinor?: number;
  currencyCode?: string;
}

export interface CreatorPerformanceRowDTO {
  creatorId: number;
  name: string;
  slug: string;
  status: string;
  primaryImageUrl: string | null;
  successfulTips?: number;
  pendingTips?: number;
  failedTips?: number;
  refundedTips?: number;
  totalAttempts?: number;
  uniqueSupporters?: number;
  totalsByCurrency?: Record<string, CurrencyTotalsDTO>;
  todayByCurrency?: Record<string, CurrencyTotalsDTO>;
  monthByCurrency?: Record<string, CurrencyTotalsDTO>;
  averageByCurrency?: Record<string, number>;
  selectedCurrencies?: string[];
  mostRecentTransactionAt?: string | null;
  trendPercent?: number | null;
}

export interface AdminOverviewDTO {
  range: {
    preset: string;
    fromDate: string | null;
    toDate: string | null;
    currencyCode: string | null;
  };
  summary: {
    activeCreators: number;
    totalCreators: number;
    successfulTransactions?: number;
    pendingTransactions?: number;
    failedTransactions?: number;
    refundedTransactions?: number;
    flaggedTransactions?: number;
    uniqueSupporters?: number;
    totalGrossByCurrency?: Record<string, CurrencyTotalsDTO>;
    rangeGrossByCurrency?: Record<string, CurrencyTotalsDTO>;
    todayByCurrency?: Record<string, CurrencyTotalsDTO>;
    weekByCurrency?: Record<string, CurrencyTotalsDTO>;
    monthByCurrency?: Record<string, CurrencyTotalsDTO>;
    averageTipByCurrency?: Record<string, number>;
    availableCurrencies?: string[];
    restrictedFinancials?: boolean;
  };
  timeSeries?: RevenueTimeSeriesPointDTO[];
  creatorBreakdown: CreatorPerformanceRowDTO[];
  providerBreakdown?: ProviderPerformanceDTO[];
  recentActivity?: RecentActivityItemDTO[];
}

export interface AdminTransactionDTO {
  id: number;
  reference: string;
  creatorId: number;
  supporterId: number | null;
  creatorName: string;
  creatorSlug: string;
  creatorImageUrl?: string | null;
  categoryNameSnapshot: string;
  paymentDescription: string;
  supporterName: string;
  supporterDisplayLabel: string;
  supporterEmail: string;
  providerPayerName: string;
  providerPayerEmail: string;
  isAnonymous: boolean;
  message: string;
  moderationStatus: string;
  amountMinor: number;
  currencyCode: string;
  processingCurrency: string;
  settlementCurrency: string;
  providerCode: string;
  providerReference: string | null;
  providerTransactionId: string | null;
  paymentMethod: string;
  status: string;
  grossAmountMinor: number;
  providerFeeMinor: number;
  netAmountMinor: number;
  verificationSource: string;
  attributionMode?: string;
  recoveryFromReference?: string | null;
  acknowledgementAccepted?: boolean;
  acknowledgementAcceptedAt?: string | null;
  acknowledgementPolicyVersion?: string;
  verifiedAt: string | null;
  completedAt: string | null;
  isFlagged: boolean;
  flagReason: string;
  flaggedByEmail: string;
  flaggedAt: string | null;
  metadataJson?: Record<string, unknown>;
  createdAt: string;
  updatedAt?: string;
}

export interface PaymentEventDTO {
  id: number;
  transactionId: number | null;
  providerCode: string;
  eventType: string;
  providerEventId: string;
  signatureValid: boolean;
  payloadJson: Record<string, unknown>;
  processedAt: string;
}

export interface TransactionNoteDTO {
  id: number;
  transactionId: number;
  authorEmail: string;
  authorRole: string;
  note: string;
  createdAt: string;
}

export interface AdminTransactionDetailDTO {
  transaction: AdminTransactionDTO;
  events: PaymentEventDTO[];
  notes: TransactionNoteDTO[];
  auditHistory: AuditLogDTO[];
}

export interface CreatorAnalyticsDTO {
  creator: {
    id: number;
    name: string;
    slug: string;
    status: string;
    shortIntro: string;
    primaryImageUrl: string | null;
  };
  stats: CreatorPerformanceRowDTO;
  providerBreakdown: ProviderPerformanceDTO[];
  transactions: AdminTransactionDTO[];
}

export interface SupporterSummaryDTO {
  id: number;
  normalizedEmail: string | null;
  displayName: string;
  providerPayerName: string;
  internalNotes: string;
  isFlagged: boolean;
  transactionCount: number;
  verifiedCount: number;
  totalsByCurrency: Record<string, CurrencyTotalsDTO>;
  mostRecentTransactionAt: string | null;
  creatorsSupported: Array<{ id: number; name: string; slug: string }>;
  createdAt: string;
}

export interface SupporterDetailDTO {
  supporter: SupporterSummaryDTO;
  transactions: AdminTransactionDTO[];
}

export interface StaffMemberDTO {
  id: number;
  email: string;
  displayName: string;
  permissionsJson: StaffPermissions;
  isActive: boolean;
  invitedByEmail: string;
  createdAt: string;
}

export interface PaymentProviderDTO {
  id: number;
  code: string;
  displayName: string;
  isEnabled: boolean;
  mode: string;
  publicConfigJson: Record<string, unknown>;
  webhookConfigured: boolean;
  healthStatus: string;
  lastHealthCheckAt: string | null;
}

export interface AuditLogDTO {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  detailsJson: Record<string, unknown>;
  ipAddress: string;
  createdAt: string;
}
