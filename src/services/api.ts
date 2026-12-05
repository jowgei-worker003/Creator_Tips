import type {
  AdminCreatorDTO,
  AdminOverviewDTO,
  AdminTransactionDetailDTO,
  AdminTransactionDTO,
  AppreciationCategoryDTO,
  AuditLogDTO,
  BrandConfig,
  CreatorAnalyticsDTO,
  PaymentProviderDTO,
  PublicCreatorPageData,
  PublicCreatorSummary,
  StaffMemberDTO,
  SupportedCurrencyDTO,
  SupporterDetailDTO,
  SupporterSummaryDTO,
  TelegramPublicDiscoveryDTO,
  TransactionNoteDTO,
} from '../types/index.ts';

async function parseJson<T>(res: Response): Promise<T> {
  let parsed = true;
  const data = (await res.json().catch(() => {
    parsed = false;
    return {};
  })) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  if (!parsed) {
    throw new Error('Unexpected response from server. Please refresh and try again.');
  }
  return data;
}

export async function fetchPublicBootstrap(): Promise<{
  brand: BrandConfig;
  telegram: TelegramPublicDiscoveryDTO;
}> {
  const res = await fetch('/api/public/bootstrap');
  return parseJson(res);
}

export async function fetchPublicCreator(
  slug: string
): Promise<PublicCreatorPageData> {
  const res = await fetch(`/api/public/creators/${encodeURIComponent(slug)}`);
  return parseJson(res);
}

export interface InitializePaymentPayload {
  creatorSlug: string;
  categoryId: number | null;
  categoryName: string;
  amountMajor: number;
  currencyCode: string;
  providerCode: 'paystack' | 'paypal' | 'paypal_hosted';
  supporterName?: string;
  supporterEmail?: string;
  isAnonymous?: boolean;
  message?: string;
  recoveryFromReference?: string;
  acknowledgementAccepted: boolean;
  acknowledgementPolicyVersion?: string;
}

export interface InitializePaymentResponse {
  reference: string;
  status: string;
  providerCode: 'paystack' | 'paypal' | 'paypal_hosted';
  configured?: boolean;
  mode?: string;
  orderId?: string;
  authorizationUrl?: string;
  hostedButtonId?: string;
  hostedPaymentUrl?: string;
  sdkClientId?: string;
  pricingMode?: 'fixed' | 'customer_set';
  attributionMode?: string;
  callbackUrl?: string;
  cancelToken?: string;
  verificationModel?: string;
  amountMinor: number;
  currencyCode: string;
  processingCurrency: string;
  settlementCurrency: string;
  notice?: string;
  recoveryAllowed?: boolean;
}

export class PaymentInitializeError extends Error {
  status: number;
  reference?: string;
  recoveryAllowed: boolean;
  alreadyCompleted: boolean;
  requiresStatusCheck: boolean;

  constructor(
    message: string,
    opts: {
      status: number;
      reference?: string;
      recoveryAllowed?: boolean;
      alreadyCompleted?: boolean;
      requiresStatusCheck?: boolean;
    }
  ) {
    super(message);
    this.name = 'PaymentInitializeError';
    this.status = opts.status;
    this.reference = opts.reference;
    this.recoveryAllowed = Boolean(opts.recoveryAllowed);
    this.alreadyCompleted = Boolean(opts.alreadyCompleted);
    this.requiresStatusCheck = Boolean(opts.requiresStatusCheck);
  }
}

export async function initializeTipPayment(
  payload: InitializePaymentPayload
): Promise<InitializePaymentResponse> {
  const res = await fetch('/api/payments/initialize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let parsed = true;
  const data = (await res.json().catch(() => {
    parsed = false;
    return {};
  })) as InitializePaymentResponse & {
    error?: string;
    alreadyCompleted?: boolean;
    requiresStatusCheck?: boolean;
  };
  if (!res.ok) {
    throw new PaymentInitializeError(
      data.error || `Could not start payment (${res.status}).`,
      {
        status: res.status,
        reference: data.reference,
        recoveryAllowed: data.recoveryAllowed,
        alreadyCompleted: data.alreadyCompleted,
        requiresStatusCheck: data.requiresStatusCheck,
      }
    );
  }
  if (
    !parsed ||
    !data.reference ||
    typeof data.currencyCode !== 'string' ||
    !data.currencyCode.trim()
  ) {
    throw new PaymentInitializeError(
      'Unable to prepare checkout right now. Please refresh and try again.',
      {
        status: res.status || 502,
        recoveryAllowed: true,
      }
    );
  }
  return data;
}

export interface VerifiedPaymentDTO {
  reference: string;
  status: 'pending' | 'succeeded' | 'failed' | 'cancelled' | 'refunded';
  providerCode: string;
  paymentMethod: string;
  verificationSource: string;
  attributionMode?: string;
  recoveryFromReference?: string | null;
  verifiedAt: string | null;
  amountMinor: number;
  currencyCode: string;
  processingCurrency: string;
  settlementCurrency: string;
  categoryName: string;
  supporterName: string;
  message: string;
  creator: {
    name: string;
    slug: string;
  };
  paystackConfigured: boolean;
  paypalConfigured: boolean;
  createdAt: string;
}

export async function verifyPaymentByReference(
  reference: string
): Promise<VerifiedPaymentDTO> {
  const res = await fetch(`/api/payments/verify/${encodeURIComponent(reference)}`);
  return parseJson(res);
}

export async function cancelPendingPayment(reference: string, cancelToken?: string) {
  const res = await fetch(`/api/payments/${encodeURIComponent(reference)}/cancel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cancelToken: cancelToken || '' }),
  });
  return parseJson<{ reference: string; status: string }>(res);
}

// Authenticated Admin API Helper
export function createAdminApi(getToken: () => Promise<string | null>) {
  async function authHeaders(extra?: Record<string, string>) {
    const token = await getToken();
    if (!token) throw new Error('Authentication session expired. Please sign in again.');
    return {
      Authorization: `Bearer ${token}`,
      ...extra,
    };
  }

  return {
    async getOverview(params?: {
      preset?: string;
      fromDate?: string;
      toDate?: string;
      currencyCode?: string;
    }): Promise<AdminOverviewDTO> {
      const qs = new URLSearchParams();
      if (params?.preset) qs.set('preset', params.preset);
      if (params?.fromDate) qs.set('fromDate', params.fromDate);
      if (params?.toDate) qs.set('toDate', params.toDate);
      if (params?.currencyCode) qs.set('currencyCode', params.currencyCode);
      const query = qs.toString();
      const res = await fetch(`/api/admin/overview${query ? `?${query}` : ''}`, {
        headers: await authHeaders(),
      });
      return parseJson(res);
    },

    async getCreatorAnalytics(creatorId: number): Promise<CreatorAnalyticsDTO> {
      const res = await fetch(`/api/admin/creators/${creatorId}/analytics`, {
        headers: await authHeaders(),
      });
      return parseJson(res);
    },

    async checkCreatorSlug(slug: string, excludeId?: number) {
      const qs = new URLSearchParams({ slug });
      if (excludeId) qs.set('excludeId', String(excludeId));
      const res = await fetch(`/api/admin/creators/check-slug?${qs.toString()}`, {
        headers: await authHeaders(),
      });
      return parseJson<{ available: boolean; normalized: string; reason?: string }>(res);
    },

    async getCreators(): Promise<{ creators: AdminCreatorDTO[] }> {
      const res = await fetch('/api/admin/creators', {
        headers: await authHeaders(),
      });
      return parseJson(res);
    },

    async createCreator(payload: Record<string, unknown>) {
      const res = await fetch('/api/admin/creators', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ creator: AdminCreatorDTO }>(res);
    },

    async updateCreator(id: number, payload: Record<string, unknown>) {
      const res = await fetch(`/api/admin/creators/${id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ creator: AdminCreatorDTO }>(res);
    },

    async deleteCreator(id: number) {
      const res = await fetch(`/api/admin/creators/${id}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      return parseJson<{ mode: string; reason: string }>(res);
    },

    async uploadCreatorImage(
      creatorId: number,
      file: File,
      altText: string,
      isPrimary = false
    ) {
      const form = new FormData();
      form.append('image', file);
      form.append('altText', altText);
      form.append('isPrimary', String(isPrimary));
      const res = await fetch(`/api/admin/creators/${creatorId}/images`, {
        method: 'POST',
        headers: await authHeaders(),
        body: form,
      });
      return parseJson<{ images: AdminCreatorDTO['images'] }>(res);
    },

    async replaceCreatorImage(
      creatorId: number,
      imageId: number,
      file: File,
      altText?: string
    ) {
      const form = new FormData();
      form.append('image', file);
      if (altText) form.append('altText', altText);
      const res = await fetch(
        `/api/admin/creators/${creatorId}/images/${imageId}/replace`,
        {
          method: 'PUT',
          headers: await authHeaders(),
          body: form,
        }
      );
      return parseJson<{ images: AdminCreatorDTO['images'] }>(res);
    },

    async setPrimaryImage(creatorId: number, imageId: number) {
      const res = await fetch(
        `/api/admin/creators/${creatorId}/images/${imageId}/primary`,
        {
          method: 'PATCH',
          headers: await authHeaders(),
        }
      );
      return parseJson<{ images: AdminCreatorDTO['images'] }>(res);
    },

    async reorderImages(creatorId: number, imageIds: number[]) {
      const res = await fetch(`/api/admin/creators/${creatorId}/images/reorder`, {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ imageIds }),
      });
      return parseJson<{ images: AdminCreatorDTO['images'] }>(res);
    },

    async deleteImage(creatorId: number, imageId: number) {
      const res = await fetch(
        `/api/admin/creators/${creatorId}/images/${imageId}`,
        {
          method: 'DELETE',
          headers: await authHeaders(),
        }
      );
      return parseJson<{ images: AdminCreatorDTO['images'] }>(res);
    },

    async getCategories() {
      const res = await fetch('/api/admin/categories', {
        headers: await authHeaders(),
      });
      return parseJson<{ categories: AppreciationCategoryDTO[] }>(res);
    },

    async createCategory(payload: Record<string, unknown>) {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ category: AppreciationCategoryDTO }>(res);
    },

    async updateCategory(id: number, payload: Record<string, unknown>) {
      const res = await fetch(`/api/admin/categories/${id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ category: AppreciationCategoryDTO }>(res);
    },

    async deleteCategory(id: number) {
      const res = await fetch(`/api/admin/categories/${id}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      return parseJson<{ deleted: boolean }>(res);
    },

    async getTransactions(params: Record<string, string | number | undefined>) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && String(v).trim() !== '') {
          qs.set(k, String(v));
        }
      }
      const res = await fetch(`/api/admin/transactions?${qs.toString()}`, {
        headers: await authHeaders(),
      });
      return parseJson<{
        items: AdminTransactionDTO[];
        total: number;
        page: number;
        pageSize: number;
      }>(res);
    },

    async downloadTransactionsCsv(params: Record<string, string | number | undefined>) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && String(v).trim() !== '') qs.set(k, String(v));
      }
      const res = await fetch(`/api/admin/transactions/export.csv?${qs.toString()}`, {
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error('Unable to export CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gratilo-transactions-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },

    async getTransactionDetail(reference: string): Promise<AdminTransactionDetailDTO> {
      const res = await fetch(
        `/api/admin/transactions/${encodeURIComponent(reference)}`,
        {
          headers: await authHeaders(),
        }
      );
      return parseJson(res);
    },

    async addTransactionNote(reference: string, note: string) {
      const res = await fetch(
        `/api/admin/transactions/${encodeURIComponent(reference)}/notes`,
        {
          method: 'POST',
          headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ note }),
        }
      );
      return parseJson<{ note: TransactionNoteDTO }>(res);
    },

    async flagTransaction(reference: string, isFlagged: boolean, flagReason = '') {
      const res = await fetch(
        `/api/admin/transactions/${encodeURIComponent(reference)}/flag`,
        {
          method: 'PATCH',
          headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ isFlagged, flagReason }),
        }
      );
      return parseJson<{ detail: AdminTransactionDetailDTO }>(res);
    },

    async reconcileTransaction(reference: string) {
      const res = await fetch(
        `/api/admin/transactions/${encodeURIComponent(reference)}/reconcile`,
        {
          method: 'POST',
          headers: await authHeaders(),
        }
      );
      return parseJson<{
        transaction: AdminTransactionDTO;
        detail?: AdminTransactionDetailDTO;
      }>(res);
    },

    async verifyHostedCapture(reference: string, captureId: string) {
      const res = await fetch(
        `/api/admin/transactions/${encodeURIComponent(reference)}/verify-hosted-capture`,
        {
          method: 'POST',
          headers: await authHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({ captureId }),
        }
      );
      return parseJson<{
        verified: boolean;
        captureStatus: string;
        detail?: AdminTransactionDetailDTO;
      }>(res);
    },

    async getSupporters(search?: string) {
      const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
      const res = await fetch(`/api/admin/supporters${qs}`, {
        headers: await authHeaders(),
      });
      return parseJson<{
        supporters: SupporterSummaryDTO[];
        anonymousTransactionsCount: number;
      }>(res);
    },

    async getSupporterDetail(supporterId: number): Promise<SupporterDetailDTO> {
      const res = await fetch(`/api/admin/supporters/${supporterId}`, {
        headers: await authHeaders(),
      });
      return parseJson(res);
    },

    async updateSupporter(
      supporterId: number,
      payload: { displayName?: string; internalNotes?: string; isFlagged?: boolean }
    ) {
      const res = await fetch(`/api/admin/supporters/${supporterId}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ detail: SupporterDetailDTO }>(res);
    },

    async downloadReportCsv(
      type:
        | 'transactions'
        | 'creator'
        | 'daily'
        | 'monthly'
        | 'providers'
        | 'failed'
        | 'refunds'
        | 'supporters',
      params?: Record<string, string | number | undefined>
    ) {
      const qs = new URLSearchParams({ type });
      if (params) {
        for (const [k, v] of Object.entries(params)) {
          if (v !== undefined && String(v).trim() !== '') qs.set(k, String(v));
        }
      }
      const res = await fetch(`/api/admin/reports/export.csv?${qs.toString()}`, {
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error('Unable to export report CSV.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gratilo-${type}-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    },

    async getStaff() {
      const res = await fetch('/api/admin/staff', {
        headers: await authHeaders(),
      });
      return parseJson<{ staff: StaffMemberDTO[] }>(res);
    },

    async saveStaff(payload: Record<string, unknown>) {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ member: StaffMemberDTO }>(res);
    },

    async updateStaff(id: number, payload: Record<string, unknown>) {
      const res = await fetch(`/api/admin/staff/${id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ member: StaffMemberDTO }>(res);
    },

    async deleteStaff(id: number) {
      const res = await fetch(`/api/admin/staff/${id}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      return parseJson<{ deleted: boolean }>(res);
    },

    async getPaymentsConfig() {
      const res = await fetch('/api/admin/payments', {
        headers: await authHeaders(),
      });
      return parseJson<{
        providers: PaymentProviderDTO[];
        currencies: SupportedCurrencyDTO[];
        serverSecretStatus: {
          paystackSecretKeyPresent: boolean;
          paystackKeyMode: string;
          paystackPublicKeyPresent: boolean;
          webhookEndpointUrl: string;
          paypalClientIdPresent: boolean;
          paypalClientSecretPresent: boolean;
          paypalWebhookIdPresent: boolean;
          paypalMode: string;
          paypalApiConfigured: boolean;
          paypalWebhookEndpointUrl: string;
          supabaseStorageConfigured?: boolean;
          supabaseUrlPresent?: boolean;
          supabaseSecretKeyPresent?: boolean;
          supabaseKeyFormat?: string;
          supabaseBucket?: string;
        };
        deploymentDiagnostics?: {
          currentOrigin: string;
          currentHost: string;
          targetDomain: string;
          targetOrigin: string;
          isCustomDomainActive: boolean;
          hostingRuntime: string;
          databaseBackend: string;
          authProvider: string;
          targetPaystackWebhookUrl: string;
          targetPayPalWebhookUrl: string;
          currentPaystackWebhookUrl: string;
          currentPayPalWebhookUrl: string;
        };
      }>(res);
    },

    async updateProvider(code: string, payload: Record<string, unknown>) {
      const res = await fetch(`/api/admin/payments/providers/${code}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ provider: PaymentProviderDTO }>(res);
    },

    async uploadPayPalHostedQr(file: File, creatorId?: number) {
      const form = new FormData();
      form.append('qr', file);
      if (creatorId) form.append('creatorId', String(creatorId));
      const res = await fetch('/api/admin/payments/paypal-hosted/qr', {
        method: 'POST',
        headers: await authHeaders(),
        body: form,
      });
      return parseJson<{
        scope: 'platform' | 'creator';
        creatorId?: number;
        qrCodeImageUrl: string;
      }>(res);
    },

    async deletePayPalHostedQr(creatorId?: number) {
      const qs = creatorId ? `?creatorId=${creatorId}` : '';
      const res = await fetch(`/api/admin/payments/paypal-hosted/qr${qs}`, {
        method: 'DELETE',
        headers: await authHeaders(),
      });
      return parseJson<{ deleted: boolean }>(res);
    },

    async checkProviderHealth(code: string) {
      const res = await fetch(`/api/admin/payments/providers/${code}/health`, {
        method: 'POST',
        headers: await authHeaders(),
      });
      return parseJson<{
        health: {
          configured: boolean;
          healthy: boolean;
          mode: string;
          webhookIdConfigured?: boolean;
          message: string;
        };
      }>(res);
    },

    async updateCurrency(id: number, payload: Record<string, unknown>) {
      const res = await fetch(`/api/admin/payments/currencies/${id}`, {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ currency: SupportedCurrencyDTO }>(res);
    },

    async addCurrency(payload: Record<string, unknown>) {
      const res = await fetch('/api/admin/payments/currencies', {
        method: 'POST',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ currency: SupportedCurrencyDTO }>(res);
    },

    async getAuditLogs() {
      const res = await fetch('/api/admin/audit-logs', {
        headers: await authHeaders(),
      });
      return parseJson<{ logs: AuditLogDTO[] }>(res);
    },

    async getBrandSettings() {
      const res = await fetch('/api/admin/settings', {
        headers: await authHeaders(),
      });
      return parseJson<{ brand: BrandConfig }>(res);
    },

    async updateBrandSettings(payload: Partial<BrandConfig>) {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        headers: await authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      return parseJson<{ brand: BrandConfig }>(res);
    },

    async getTelegramStatus() {
      const res = await fetch('/api/admin/telegram/status', {
        headers: await authHeaders(),
      });
      return parseJson<{
        telegram: {
          tokenPresent: boolean;
          webhookSecretPresent: boolean;
          botUsername: string | null;
          botUrl: string | null;
          webhookUrl: string;
          operational: boolean;
        };
      }>(res);
    },

    async registerTelegramWebhook() {
      const res = await fetch('/api/admin/telegram/webhook', {
        method: 'POST',
        headers: await authHeaders(),
      });
      return parseJson<{
        ok: boolean;
        description?: string;
        status: {
          tokenPresent: boolean;
          webhookSecretPresent: boolean;
          botUsername: string | null;
          botUrl: string | null;
          webhookUrl: string;
          operational: boolean;
        };
      }>(res);
    },
  };
}
