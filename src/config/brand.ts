export interface BrandConfig {
  siteName: string;
  domain: string;
  tagline: string;
  contactEmail: string;
  primaryColor: string;
  defaultCurrency: string;
  defaultSuggestedAmounts: Record<string, number[]>;
}

export const DEFAULT_BRAND_CONFIG: BrandConfig = {
  siteName: 'Gratilo',
  domain: 'gratilo.co.ke',
  tagline: 'Thoughtful appreciation for the creators you admire.',
  contactEmail: 'hello@gratilo.co.ke',
  primaryColor: '#1B4332',
  defaultCurrency: 'KES',
  defaultSuggestedAmounts: {
    KES: [500, 1500, 3000, 5000],
    USD: [5, 15, 30, 50],
    GBP: [5, 15, 25, 50],
    EUR: [5, 15, 25, 50],
    CAD: [10, 20, 40, 75],
    KMF: [2500, 5000, 10000, 25000],
  },
};

export function getPublicCreatorUrl(
  slug: string,
  origin?: string,
  domain?: string
): string {
  const cleanSlug = slug.replace(/^\/+/, '').trim();
  if (origin && origin.startsWith('http')) {
    return `${origin.replace(/\/+$/, '')}/${cleanSlug}`;
  }
  const host = (domain || DEFAULT_BRAND_CONFIG.domain).replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return `https://${host}/${cleanSlug}`;
}
