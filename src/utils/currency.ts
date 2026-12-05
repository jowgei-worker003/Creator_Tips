export interface IsoCurrencyInfo {
  code: string;
  numericCode: string;
  name: string;
  symbol: string;
  decimals: number;
  locale: string;
}

/**
 * ISO 4217 currency registry for formatting, decimal precision, and validation.
 * Only currencies explicitly enabled for a configured payment provider are exposed to visitors.
 */
export const ISO_4217_REGISTRY: Record<string, IsoCurrencyInfo> = {
  KES: {
    code: 'KES',
    numericCode: '404',
    name: 'Kenyan Shilling',
    symbol: 'KSh',
    decimals: 2,
    locale: 'en-KE',
  },
  USD: {
    code: 'USD',
    numericCode: '840',
    name: 'US Dollar',
    symbol: '$',
    decimals: 2,
    locale: 'en-US',
  },
  GBP: {
    code: 'GBP',
    numericCode: '826',
    name: 'British Pound',
    symbol: '£',
    decimals: 2,
    locale: 'en-GB',
  },
  EUR: {
    code: 'EUR',
    numericCode: '978',
    name: 'Euro',
    symbol: '€',
    decimals: 2,
    locale: 'en-IE',
  },
  CAD: {
    code: 'CAD',
    numericCode: '124',
    name: 'Canadian Dollar',
    symbol: 'CA$',
    decimals: 2,
    locale: 'en-CA',
  },
  KMF: {
    code: 'KMF',
    numericCode: '174',
    name: 'Comorian Franc',
    symbol: 'CF',
    decimals: 0,
    locale: 'fr-KM',
  },
  ZAR: {
    code: 'ZAR',
    numericCode: '710',
    name: 'South African Rand',
    symbol: 'R',
    decimals: 2,
    locale: 'en-ZA',
  },
  NGN: {
    code: 'NGN',
    numericCode: '566',
    name: 'Nigerian Naira',
    symbol: '₦',
    decimals: 2,
    locale: 'en-NG',
  },
  GHS: {
    code: 'GHS',
    numericCode: '936',
    name: 'Ghanaian Cedi',
    symbol: 'GH₵',
    decimals: 2,
    locale: 'en-GH',
  },
  TZS: {
    code: 'TZS',
    numericCode: '834',
    name: 'Tanzanian Shilling',
    symbol: 'TSh',
    decimals: 2,
    locale: 'en-TZ',
  },
  UGX: {
    code: 'UGX',
    numericCode: '800',
    name: 'Ugandan Shilling',
    symbol: 'USh',
    decimals: 0,
    locale: 'en-UG',
  },
};

export interface SupportedCurrencyRule {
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
}

export function getIsoCurrency(code: string | null | undefined): IsoCurrencyInfo | null {
  if (typeof code !== 'string') return null;
  const upper = code.trim().toUpperCase();
  if (!upper) return null;
  return ISO_4217_REGISTRY[upper] ?? null;
}

export function majorToMinor(amountMajor: number, decimals: number): number {
  if (!Number.isFinite(amountMajor) || amountMajor < 0) {
    throw new Error('Amount must be a non-negative finite number');
  }
  const factor = Math.pow(10, decimals);
  return Math.round(amountMajor * factor);
}

export function minorToMajor(amountMinor: number, decimals: number): number {
  const safeMinor = typeof amountMinor === 'number' && Number.isFinite(amountMinor) ? amountMinor : 0;
  const factor = Math.pow(10, decimals);
  return safeMinor / factor;
}

export function formatMinorToMajorString(amountMinor: number, decimals = 2): string {
  return minorToMajor(amountMinor, decimals).toFixed(decimals);
}

export function formatMinorAmount(
  amountMinor: number,
  currencyCode: string | null | undefined,
  decimalsOverride?: number
): string {
  const upper =
    typeof currencyCode === 'string' && currencyCode.trim()
      ? currencyCode.trim().toUpperCase()
      : 'USD';
  const iso = ISO_4217_REGISTRY[upper];
  const decimals = decimalsOverride ?? iso?.decimals ?? 2;
  const major = minorToMajor(amountMinor, decimals);
  return formatMajorAmount(major, upper, decimals);
}

export function formatMajorAmount(
  amountMajor: number,
  currencyCode: string | null | undefined,
  decimalsOverride?: number
): string {
  const safeMajor =
    typeof amountMajor === 'number' && Number.isFinite(amountMajor) ? amountMajor : 0;
  const upper =
    typeof currencyCode === 'string' && currencyCode.trim()
      ? currencyCode.trim().toUpperCase()
      : 'USD';
  const iso = ISO_4217_REGISTRY[upper];
  const decimals = decimalsOverride ?? iso?.decimals ?? 2;
  const isWhole = Math.abs(safeMajor - Math.round(safeMajor)) < 1e-9;

  try {
    return new Intl.NumberFormat(iso?.locale || 'en-US', {
      style: 'currency',
      currency: upper,
      minimumFractionDigits: decimals === 0 || isWhole ? 0 : decimals,
      maximumFractionDigits: decimals,
    }).format(safeMajor);
  } catch {
    const symbol = iso?.symbol || upper;
    return `${symbol} ${safeMajor.toLocaleString('en-US', {
      minimumFractionDigits: decimals === 0 || isWhole ? 0 : decimals,
      maximumFractionDigits: decimals,
    })}`;
  }
}

export interface AmountValidationResult {
  valid: boolean;
  error?: string;
  amountMajor?: number;
  amountMinor?: number;
}

export function validateTipAmount(
  rawAmountMajor: number,
  currencyRule: SupportedCurrencyRule
): AmountValidationResult {
  if (!currencyRule.isEnabled) {
    return {
      valid: false,
      error: `${currencyRule.code} is currently not enabled for ${currencyRule.providerCode}.`,
    };
  }

  if (typeof rawAmountMajor !== 'number' || !Number.isFinite(rawAmountMajor) || rawAmountMajor <= 0) {
    return {
      valid: false,
      error: 'Please enter a valid positive appreciation amount.',
    };
  }

  if (currencyRule.minorUnitDecimals === 0 && !Number.isInteger(rawAmountMajor)) {
    return {
      valid: false,
      error: `${currencyRule.code} amounts must be whole numbers.`,
    };
  }

  // Prevent precision manipulation beyond currency decimal precision
  const factor = Math.pow(10, currencyRule.minorUnitDecimals);
  const roundedMajor = Math.round(rawAmountMajor * factor) / factor;
  if (Math.abs(roundedMajor - rawAmountMajor) > 1e-6) {
    return {
      valid: false,
      error: `${currencyRule.code} supports up to ${currencyRule.minorUnitDecimals} decimal places.`,
    };
  }

  if (roundedMajor < currencyRule.minAmountMajor) {
    return {
      valid: false,
      error: `Minimum amount for ${currencyRule.code} is ${formatMajorAmount(
        currencyRule.minAmountMajor,
        currencyRule.code,
        currencyRule.minorUnitDecimals
      )}.`,
    };
  }

  if (roundedMajor > currencyRule.maxAmountMajor) {
    return {
      valid: false,
      error: `Maximum single appreciation for ${currencyRule.code} is ${formatMajorAmount(
        currencyRule.maxAmountMajor,
        currencyRule.code,
        currencyRule.minorUnitDecimals
      )}.`,
    };
  }

  return {
    valid: true,
    amountMajor: roundedMajor,
    amountMinor: majorToMinor(roundedMajor, currencyRule.minorUnitDecimals),
  };
}

/**
 * Canonical checkout display order requested for Gratilo:
 * 1. USD — US Dollar
 * 2. EUR — Euro
 * 3. GBP — British Pound
 * 4. KES — Kenyan Shilling (always last among primary currencies)
 */
export const PREFERRED_CURRENCY_ORDER = ['USD', 'EUR', 'GBP', 'KES'] as const;

export function getCurrencySortRank(code: string | null | undefined): number {
  if (typeof code !== 'string') return 99;
  const upper = code.trim().toUpperCase();
  if (!upper) return 99;
  const idx = (PREFERRED_CURRENCY_ORDER as readonly string[]).indexOf(upper);
  return idx === -1 ? 99 : idx;
}

export function sortCurrenciesForDisplay<T extends { code: string; displayOrder?: number }>(
  currencies: T[]
): T[] {
  return [...currencies].sort((a, b) => {
    const rankDiff = getCurrencySortRank(a.code) - getCurrencySortRank(b.code);
    if (rankDiff !== 0) return rankDiff;
    const orderDiff = (a.displayOrder ?? 99) - (b.displayOrder ?? 99);
    if (orderDiff !== 0) return orderDiff;
    return a.code.localeCompare(b.code);
  });
}

/**
 * Returns a clean display label for a supporter without ever inventing an identity.
 */
export function formatSupporterDisplayName(params: {
  isAnonymous?: boolean;
  supporterName?: string | null;
  providerPayerName?: string | null;
}): string {
  if (params.isAnonymous) return 'Anonymous supporter';
  const entered = (params.supporterName || '').trim();
  if (entered && entered.toLowerCase() !== 'supporter' && entered.toLowerCase() !== 'anonymous') {
    return entered;
  }
  const providerName = (params.providerPayerName || '').trim();
  if (providerName) {
    return providerName;
  }
  return 'Anonymous supporter';
}

/**
 * Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
 */
export function escapeCsvCell(val: unknown): string {
  const raw = String(val ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

