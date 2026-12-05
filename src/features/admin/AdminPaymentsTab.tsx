import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Globe,
  QrCode,
  RefreshCw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { PaymentProviderDTO, SupportedCurrencyDTO } from '../../types/index.ts';
import {
  DEFAULT_PAYPAL_HOSTED_CONFIG,
  getProviderDisplayLabel,
} from '../../utils/paymentRecovery.ts';

interface AdminPaymentsTabProps {
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
}

interface ServerSecretStatus {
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
}

interface DeploymentDiagnostics {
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
  telegram?: {
    tokenPresent: boolean;
    webhookSecretPresent: boolean;
    botUsername: string | null;
    botUrl: string | null;
    webhookUrl: string;
    operational: boolean;
  };
}

interface HostedFormState {
  hostedButtonId: string;
  hostedPaymentUrl: string;
  sdkClientId: string;
  currency: string;
  pricingMode: 'fixed' | 'customer_set';
  fixedAmountMajor: string;
}

export function AdminPaymentsTab({ api }: AdminPaymentsTabProps) {
  const [providers, setProviders] = useState<PaymentProviderDTO[]>([]);
  const [currencies, setCurrencies] = useState<SupportedCurrencyDTO[]>([]);
  const [secretStatus, setSecretStatus] = useState<ServerSecretStatus | null>(null);
  const [diagnostics, setDiagnostics] = useState<DeploymentDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [checkingHealth, setCheckingHealth] = useState<string | null>(null);

  // PayPal Hosted Checkout form state
  const [hostedForm, setHostedForm] = useState<HostedFormState>({
    hostedButtonId: DEFAULT_PAYPAL_HOSTED_CONFIG.hostedButtonId,
    hostedPaymentUrl: DEFAULT_PAYPAL_HOSTED_CONFIG.hostedPaymentUrl,
    sdkClientId: DEFAULT_PAYPAL_HOSTED_CONFIG.sdkClientId,
    currency: DEFAULT_PAYPAL_HOSTED_CONFIG.currencyCode,
    pricingMode: DEFAULT_PAYPAL_HOSTED_CONFIG.pricingMode,
    fixedAmountMajor: '',
  });
  const [savingHosted, setSavingHosted] = useState(false);
  const [uploadingQr, setUploadingQr] = useState(false);
  const [registeringTg, setRegisteringTg] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPaymentsConfig();
      setProviders(res.providers);
      setCurrencies(res.currencies);
      setSecretStatus(res.serverSecretStatus);
      setDiagnostics(res.deploymentDiagnostics || null);

      const hosted = res.providers.find((p) => p.code === 'paypal_hosted');
      const cfg = (hosted?.publicConfigJson || {}) as Record<string, unknown>;
      setHostedForm({
        hostedButtonId:
          typeof cfg.hostedButtonId === 'string' && cfg.hostedButtonId
            ? cfg.hostedButtonId
            : DEFAULT_PAYPAL_HOSTED_CONFIG.hostedButtonId,
        hostedPaymentUrl:
          typeof cfg.hostedPaymentUrl === 'string' && cfg.hostedPaymentUrl
            ? cfg.hostedPaymentUrl
            : DEFAULT_PAYPAL_HOSTED_CONFIG.hostedPaymentUrl,
        sdkClientId:
          typeof cfg.sdkClientId === 'string' && cfg.sdkClientId
            ? cfg.sdkClientId
            : DEFAULT_PAYPAL_HOSTED_CONFIG.sdkClientId,
        currency:
          typeof cfg.currencyCode === 'string' && cfg.currencyCode
            ? cfg.currencyCode.toUpperCase()
            : DEFAULT_PAYPAL_HOSTED_CONFIG.currencyCode,
        pricingMode: cfg.pricingMode === 'customer_set' ? 'customer_set' : 'fixed',
        fixedAmountMajor:
          typeof cfg.fixedAmountMajor === 'number' && cfg.fixedAmountMajor > 0
            ? String(cfg.fixedAmountMajor)
            : '',
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleHealthCheck = async (code: string) => {
    setCheckingHealth(code);
    setError(null);
    setNotice(null);
    try {
      const res = await api.checkProviderHealth(code);
      setNotice(res.health.message);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCheckingHealth(null);
    }
  };

  const handleCopyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setNotice(`Copied value: ${value}`);
    }
  };

  const handleSaveHostedConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHosted(true);
    setError(null);
    setNotice(null);
    try {
      const fixedVal = hostedForm.fixedAmountMajor.trim()
        ? Number(hostedForm.fixedAmountMajor)
        : null;
      await api.updateProvider('paypal_hosted', {
        hostedButtonId: hostedForm.hostedButtonId.trim(),
        hostedPaymentUrl: hostedForm.hostedPaymentUrl.trim(),
        sdkClientId: hostedForm.sdkClientId.trim(),
        currencyCode: hostedForm.currency.trim().toUpperCase(),
        pricingMode: hostedForm.pricingMode,
        fixedAmountMajor:
          hostedForm.pricingMode === 'fixed' && fixedVal && Number.isFinite(fixedVal)
            ? fixedVal
            : null,
      });
      setNotice('PayPal Hosted Checkout configuration saved.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingHosted(false);
    }
  };

  const handleUploadPlatformQr = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingQr(true);
    setError(null);
    setNotice(null);
    try {
      await api.uploadPayPalHostedQr(file);
      setNotice('PayPal Hosted QR code uploaded and activated.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingQr(false);
    }
  };

  const handleDeletePlatformQr = async () => {
    setUploadingQr(true);
    setError(null);
    setNotice(null);
    try {
      await api.deletePayPalHostedQr();
      setNotice('PayPal Hosted QR code removed.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingQr(false);
    }
  };

  const paystack = providers.find((p) => p.code === 'paystack');
  const paypal = providers.find((p) => p.code === 'paypal');
  const paypalHosted = providers.find((p) => p.code === 'paypal_hosted');
  const platformQrUrl =
    typeof paypalHosted?.publicConfigJson?.qrCodeImageUrl === 'string' &&
    paypalHosted.publicConfigJson.qrCodeImageUrl
      ? paypalHosted.publicConfigJson.qrCodeImageUrl
      : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium text-[#141413]">
          Payments &amp; Multi-Currency
        </h1>
        <p className="text-xs text-[#57534E]">
          Owner-only payment architecture. All private API keys, client secrets, and webhook IDs live strictly in server environment secrets and are never exposed to the browser.
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#1B4332]/20 bg-[#F0FDF4] px-4 py-3 text-xs font-medium text-[#166534]">
          {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {loading ? (
        <div className="h-48 animate-pulse rounded-xl border border-[#E5E5E0] bg-white" />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Paystack Card */}
          {paystack && secretStatus && (
            <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-medium text-[#141413]">
                    Paystack Integration
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Card, M-Pesa &amp; Bank · Server API verification &amp; HMAC-SHA512 webhooks
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await api.updateProvider('paystack', { isEnabled: !paystack.isEnabled });
                    await load();
                  }}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold ${
                    paystack.isEnabled
                      ? 'bg-[#1B4332] text-white'
                      : 'border border-[#E5E5E0] bg-white text-[#57534E]'
                  }`}
                >
                  {paystack.isEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Server Secret Key (PAYSTACK_SECRET_KEY)</dt>
                  <dd
                    className={`font-medium ${
                      secretStatus.paystackSecretKeyPresent ? 'text-[#166534]' : 'text-[#92400E]'
                    }`}
                  >
                    {secretStatus.paystackSecretKeyPresent ? 'Configured on server' : 'Not configured yet'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Detected Key Mode</dt>
                  <dd className="font-mono-tabular uppercase font-medium text-[#141413]">
                    {secretStatus.paystackKeyMode}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Integration Health</dt>
                  <dd className="capitalize font-medium text-[#141413]">
                    {paystack.healthStatus.replace(/_/g, ' ')}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Signed Webhook Received</dt>
                  <dd className="font-medium text-[#141413]">
                    {paystack.webhookConfigured ? 'Verified' : 'Awaiting first signed event'}
                  </dd>
                </div>
              </dl>

              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[#57534E]">
                  Paystack Webhook URL (Paystack Dashboard → Settings → API Keys &amp; Webhooks)
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 py-2 font-mono-tabular text-[11px] text-[#141413]">
                    {secretStatus.webhookEndpointUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('paystack', secretStatus.webhookEndpointUrl)
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    {copiedKey === 'paystack' ? (
                      <Check className="h-3.5 w-3.5 text-[#1B4332]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === 'paystack' ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              <button
                type="button"
                disabled={checkingHealth === 'paystack'}
                onClick={() => void handleHealthCheck('paystack')}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${checkingHealth === 'paystack' ? 'animate-spin' : ''}`}
                />
                Test Paystack Connection
              </button>
            </section>
          )}

          {/* PayPal Business Checkout (Official REST Orders API v2) Card */}
          {paypal && secretStatus && (
            <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-medium text-[#141413]">
                    PayPal Business Checkout (REST API)
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Orders API v2 (app: basic_Gradilo) · Dynamic amounts, server capture &amp; signed webhooks
                  </p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await api.updateProvider('paypal', { isEnabled: !paypal.isEnabled });
                      await load();
                    } catch (err) {
                      setError((err as Error).message);
                    }
                  }}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold ${
                    paypal.isEnabled
                      ? 'bg-[#1B4332] text-white'
                      : 'border border-[#E5E5E0] bg-white text-[#57534E]'
                  }`}
                >
                  {paypal.isEnabled ? 'Enabled' : 'Disabled'}
                </button>
              </div>

              <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-xs">
                <div className="flex items-center justify-between py-2.5">
                  <dt className="font-mono-tabular text-[#57534E]">PAYPAL_CLIENT_ID</dt>
                  <dd
                    className={`font-medium ${
                      secretStatus.paypalClientIdPresent ? 'text-[#166534]' : 'text-[#92400E]'
                    }`}
                  >
                    {secretStatus.paypalClientIdPresent ? 'Configured on server' : 'Not set'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="font-mono-tabular text-[#57534E]">PAYPAL_CLIENT_SECRET</dt>
                  <dd
                    className={`font-medium ${
                      secretStatus.paypalClientSecretPresent ? 'text-[#166534]' : 'text-[#92400E]'
                    }`}
                  >
                    {secretStatus.paypalClientSecretPresent ? 'Configured on server' : 'Not set'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="font-mono-tabular text-[#57534E]">PAYPAL_WEBHOOK_ID</dt>
                  <dd
                    className={`font-medium ${
                      secretStatus.paypalWebhookIdPresent ? 'text-[#166534]' : 'text-[#92400E]'
                    }`}
                  >
                    {secretStatus.paypalWebhookIdPresent ? 'Configured on server' : 'Register webhook first'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="font-mono-tabular text-[#57534E]">PAYPAL_MODE</dt>
                  <dd className="font-mono-tabular uppercase font-medium text-[#141413]">
                    {secretStatus.paypalMode}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Integration Health</dt>
                  <dd className="capitalize font-medium text-[#141413]">
                    {paypal.healthStatus.replace(/_/g, ' ')}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2.5">
                  <dt className="text-[#57534E]">Verified Webhook Received</dt>
                  <dd className="font-medium text-[#141413]">
                    {paypal.webhookConfigured ? 'Verified' : 'Awaiting first signed event'}
                  </dd>
                </div>
              </dl>

              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[#57534E]">
                  PayPal REST Webhook URL (Developer Dashboard → Live → basic_Gradilo → Webhooks)
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 truncate rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 py-2 font-mono-tabular text-[11px] text-[#141413]">
                    {secretStatus.paypalWebhookEndpointUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopyText('paypal', secretStatus.paypalWebhookEndpointUrl)
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    {copiedKey === 'paypal' ? (
                      <Check className="h-3.5 w-3.5 text-[#1B4332]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copiedKey === 'paypal' ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-[11px] leading-relaxed text-[#78716C]">
                  Subscribe to <span className="font-mono-tabular">PAYMENT.CAPTURE.COMPLETED</span>,{' '}
                  <span className="font-mono-tabular">PAYMENT.CAPTURE.DENIED</span>,{' '}
                  <span className="font-mono-tabular">PAYMENT.CAPTURE.REFUNDED</span>, and{' '}
                  <span className="font-mono-tabular">CHECKOUT.ORDER.APPROVED</span>. This same endpoint verifies both REST API and Hosted Button captures.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checkingHealth === 'paypal'}
                  onClick={() => void handleHealthCheck('paypal')}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${checkingHealth === 'paypal' ? 'animate-spin' : ''}`}
                  />
                  Test PayPal API Connection
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const currentlyPaused = Boolean(
                      paypal.publicConfigJson?.temporarilyUnavailable
                    );
                    try {
                      await api.updateProvider('paypal', {
                        temporarilyUnavailable: !currentlyPaused,
                      });
                      setNotice(
                        !currentlyPaused
                          ? 'PayPal marked temporarily unavailable for supporters while retaining configuration.'
                          : 'PayPal supporter checkout restored.'
                      );
                      await load();
                    } catch (err) {
                      setError((err as Error).message);
                    }
                  }}
                  className={`inline-flex min-h-[40px] items-center rounded-xl border px-3.5 text-xs font-semibold ${
                    paypal.publicConfigJson?.temporarilyUnavailable
                      ? 'border-[#D97706]/35 bg-[#FFFBEB] text-[#92400E]'
                      : 'border-[#E5E5E0] bg-white text-[#57534E] hover:bg-[#F4F4F2]'
                  }`}
                >
                  {paypal.publicConfigJson?.temporarilyUnavailable
                    ? 'Paused for Supporters (Click to Resume)'
                    : 'Pause Supporter Checkout'}
                </button>
              </div>
            </section>
          )}
        </div>
      )}

      {/* PayPal Hosted Checkout (Payment Links & Buttons) Card */}
      {!loading && paypalHosted && (
        <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-medium text-[#141413]">
                PayPal Hosted Checkout (Payment Links &amp; Buttons)
              </h2>
              <p className="text-xs text-[#57534E]">
                Alternative PayPal checkout route using PayPal’s official Hosted Buttons SDK, direct payment URL, and optional scannable QR code.
              </p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await api.updateProvider('paypal_hosted', {
                    isEnabled: !paypalHosted.isEnabled,
                  });
                  await load();
                } catch (err) {
                  setError((err as Error).message);
                }
              }}
              className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold ${
                paypalHosted.isEnabled
                  ? 'bg-[#1B4332] text-white'
                  : 'border border-[#E5E5E0] bg-white text-[#57534E]'
              }`}
            >
              {paypalHosted.isEnabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="grid gap-5 lg:grid-cols-3">
            <form onSubmit={handleSaveHostedConfig} className="space-y-3.5 lg:col-span-2">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="hosted-button-id"
                    className="text-xs font-medium text-[#57534E]"
                  >
                    Hosted Button ID
                  </label>
                  <input
                    id="hosted-button-id"
                    required
                    value={hostedForm.hostedButtonId}
                    onChange={(e) =>
                      setHostedForm((prev) => ({
                        ...prev,
                        hostedButtonId: e.target.value,
                      }))
                    }
                    className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="hosted-currency"
                    className="text-xs font-medium text-[#57534E]"
                  >
                    Configured Currency
                  </label>
                  <input
                    id="hosted-currency"
                    required
                    maxLength={3}
                    value={hostedForm.currency}
                    onChange={(e) =>
                      setHostedForm((prev) => ({
                        ...prev,
                        currency: e.target.value.toUpperCase(),
                      }))
                    }
                    className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-xs uppercase focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="hosted-payment-url"
                  className="text-xs font-medium text-[#57534E]"
                >
                  Hosted Payment URL (must be https://www.paypal.com/ncp/payment/...)
                </label>
                <input
                  id="hosted-payment-url"
                  type="url"
                  required
                  value={hostedForm.hostedPaymentUrl}
                  onChange={(e) =>
                    setHostedForm((prev) => ({
                      ...prev,
                      hostedPaymentUrl: e.target.value,
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="hosted-sdk-client-id"
                  className="text-xs font-medium text-[#57534E]"
                >
                  Public PayPal SDK Client ID (from PayPal Hosted Button embed code — safe for browser)
                </label>
                <input
                  id="hosted-sdk-client-id"
                  required
                  value={hostedForm.sdkClientId}
                  onChange={(e) =>
                    setHostedForm((prev) => ({
                      ...prev,
                      sdkClientId: e.target.value,
                    }))
                  }
                  className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-[11px] focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label
                    htmlFor="hosted-pricing-mode"
                    className="text-xs font-medium text-[#57534E]"
                  >
                    Button Pricing Mode on PayPal
                  </label>
                  <select
                    id="hosted-pricing-mode"
                    value={hostedForm.pricingMode}
                    onChange={(e) =>
                      setHostedForm((prev) => ({
                        ...prev,
                        pricingMode: e.target.value as 'fixed' | 'customer_set',
                      }))
                    }
                    className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  >
                    <option value="fixed">Fixed price configured on PayPal</option>
                    <option value="customer_set">Customer-set price on PayPal</option>
                  </select>
                </div>

                {hostedForm.pricingMode === 'fixed' && (
                  <div className="space-y-1">
                    <label
                      htmlFor="hosted-fixed-amount"
                      className="text-xs font-medium text-[#57534E]"
                    >
                      Optional Display Price ({hostedForm.currency})
                    </label>
                    <input
                      id="hosted-fixed-amount"
                      type="number"
                      step="any"
                      min="0"
                      placeholder="e.g. 10 (optional)"
                      value={hostedForm.fixedAmountMajor}
                      onChange={(e) =>
                        setHostedForm((prev) => ({
                          ...prev,
                          fixedAmountMajor: e.target.value,
                        }))
                      }
                      className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-[#FAFAF9] p-3.5 text-[11px] leading-relaxed text-[#57534E] space-y-1">
                <p className="font-semibold text-[#141413]">
                  Want supporters to enter any amount on PayPal Hosted Checkout?
                </p>
                <p>
                  In PayPal Business Dashboard → <strong>Pay &amp; Get Paid → Payment Links &amp; Buttons → Create</strong>, choose <strong>Customer set price</strong> (and optionally enable a reference/invoice note field). Paste the new Hosted Button ID and URL above, then switch Pricing Mode to <em>Customer-set price</em>. Per-creator buttons can also be set inside each creator’s Edit modal.
                </p>
              </div>

              <button
                type="submit"
                disabled={savingHosted}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
              >
                <Save className="h-3.5 w-3.5" />
                {savingHosted ? 'Saving...' : 'Save Hosted Checkout Config'}
              </button>
            </form>

            {/* Hosted PayPal QR Code Upload */}
            <div className="rounded-xl border border-[#ECECE6] bg-[#FAFAF9] p-4 space-y-3 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <QrCode className="h-4 w-4 text-[#1B4332]" />
                  <h3 className="text-xs font-semibold text-[#141413]">
                    Hosted Payment QR Code (Optional)
                  </h3>
                </div>
                <p className="text-[11px] leading-relaxed text-[#57534E]">
                  Upload the official QR code image generated by PayPal for your hosted payment link. Supporters on desktop or second devices can scan it; clickable links always remain available.
                </p>

                {platformQrUrl ? (
                  <div className="rounded-lg border border-[#E5E5E0] bg-white p-3 text-center">
                    <img
                      src={platformQrUrl}
                      alt="Platform PayPal Hosted QR Code"
                      className="mx-auto h-40 w-40 object-contain"
                    />
                  </div>
                ) : (
                  <div className="flex h-36 items-center justify-center rounded-lg border border-dashed border-[#D6D3CD] bg-white px-4 text-center text-[11px] text-[#78716C]">
                    No PayPal QR code uploaded yet
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <label className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#141413] px-3 text-xs font-semibold text-white hover:bg-[#292524]">
                  <Upload className="h-3.5 w-3.5" />
                  <span>
                    {uploadingQr
                      ? 'Uploading...'
                      : platformQrUrl
                        ? 'Replace QR'
                        : 'Upload QR'}
                  </span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingQr}
                    onChange={handleUploadPlatformQr}
                    className="hidden"
                  />
                </label>

                {platformQrUrl && (
                  <button
                    type="button"
                    disabled={uploadingQr}
                    onClick={() => void handleDeletePlatformQr()}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#DC2626]/30 bg-white px-3 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Remove
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Custom Domain (gratilo.co.ke) & Webhook Migration Diagnostics */}
      {!loading && diagnostics && (
        <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Globe className="mt-0.5 h-5 w-5 shrink-0 text-[#1B4332]" />
              <div>
                <h2 className="font-display text-lg font-medium text-[#141413]">
                  Custom Domain ({diagnostics.targetDomain}) &amp; Webhook Migration
                </h2>
                <p className="text-xs text-[#57534E]">
                  Live deployment architecture detected from this server and exact production endpoints for your HostAfrica domain cutover.
                </p>
              </div>
            </div>
            <span
              className={`inline-flex min-h-[30px] items-center rounded-lg px-3 text-xs font-semibold ${
                diagnostics.isCustomDomainActive
                  ? 'bg-[#1B4332]/10 text-[#1B4332]'
                  : 'border border-[#E5E5E0] text-[#92400E]'
              }`}
            >
              {diagnostics.isCustomDomainActive
                ? `${diagnostics.targetDomain} Live`
                : 'Temporary Preview Host'}
            </span>
          </div>

          <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-[#57534E]">Active Host</dt>
              <dd className="font-mono-tabular font-medium text-[#141413]">
                {diagnostics.currentOrigin}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-[#57534E]">Target Custom Domain</dt>
              <dd className="font-mono-tabular font-semibold text-[#1B4332]">
                {diagnostics.targetOrigin}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-[#57534E]">Hosting Stack</dt>
              <dd className="text-[#141413]">{diagnostics.hostingRuntime}</dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <dt className="text-[#57534E]">Database &amp; Auth</dt>
              <dd className="text-[#141413]">
                {diagnostics.databaseBackend} · {diagnostics.authProvider}
              </dd>
            </div>
          </dl>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[#57534E]">
                Target PayPal Webhook URL (after {diagnostics.targetDomain} SSL is live)
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 py-2 font-mono-tabular text-[11px] text-[#141413]">
                  {diagnostics.targetPayPalWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      'target-paypal',
                      diagnostics.targetPayPalWebhookUrl
                    )
                  }
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                >
                  {copiedKey === 'target-paypal' ? (
                    <Check className="h-3.5 w-3.5 text-[#1B4332]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === 'target-paypal' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-medium text-[#57534E]">
                Target Paystack Webhook URL (after {diagnostics.targetDomain} SSL is live)
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 truncate rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 py-2 font-mono-tabular text-[11px] text-[#141413]">
                  {diagnostics.targetPaystackWebhookUrl}
                </code>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      'target-paystack',
                      diagnostics.targetPaystackWebhookUrl
                    )
                  }
                  className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                >
                  {copiedKey === 'target-paystack' ? (
                    <Check className="h-3.5 w-3.5 text-[#1B4332]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  {copiedKey === 'target-paystack' ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          </div>

          <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-[#57534E]">
            <li>
              <strong>Export existing HostAfrica DNS records first</strong> — preserve all MX, SPF, DKIM, DMARC, and TXT verification records so email never breaks.
            </li>
            <li>
              Map <strong>{diagnostics.targetDomain}</strong> and <strong>www.{diagnostics.targetDomain}</strong> to your Cloud Run deployment and verify HTTPS SSL is active on both hosts.
            </li>
            <li>
              Add <strong>{diagnostics.targetDomain}</strong> and <strong>www.{diagnostics.targetDomain}</strong> to Firebase Authentication → Settings → Authorized domains.
            </li>
            <li>
              In PayPal Developer Dashboard (Live → <em>basic_Gradilo</em>), add the new <span className="font-mono-tabular">{diagnostics.targetPayPalWebhookUrl}</span> webhook alongside your existing one, update <span className="font-mono-tabular">PAYPAL_WEBHOOK_ID</span> in server secrets, verify a live/test webhook event succeeds, and only then remove the old preview webhook.
            </li>
          </ol>
        </section>
      )}

      {/* Creator Image Storage (Supabase Storage) Card */}
      {!loading && secretStatus && (
        <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-medium text-[#141413]">
                Creator Photo Storage (Supabase Storage)
              </h2>
              <p className="text-xs text-[#57534E]">
                Required persistent media storage for creator profile, gallery photos, and PayPal QR codes (`creator-images` bucket). Uploads fail explicitly if Supabase is missing rather than saving to temporary container disk.
              </p>
            </div>
            <span
              className={`inline-flex min-h-[30px] items-center rounded-lg px-3 text-xs font-semibold ${
                secretStatus.supabaseStorageConfigured
                  ? 'bg-[#1B4332]/10 text-[#1B4332]'
                  : 'border border-[#DC2626]/30 bg-[#FEF2F2] text-[#991B1B]'
              }`}
            >
              {secretStatus.supabaseStorageConfigured
                ? 'Supabase Active'
                : 'Supabase Configuration Required'}
            </span>
          </div>

          <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">SUPABASE_URL</dt>
              <dd
                className={`font-medium ${
                  secretStatus.supabaseUrlPresent ? 'text-[#166534]' : 'text-[#92400E]'
                }`}
              >
                {secretStatus.supabaseUrlPresent ? 'Configured on server' : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">SUPABASE_SERVICE_ROLE_KEY</dt>
              <dd
                className={`font-medium ${
                  secretStatus.supabaseSecretKeyPresent &&
                  secretStatus.supabaseKeyFormat !== 'sb_publishable_wrong'
                    ? 'text-[#166534]'
                    : 'text-[#92400E]'
                }`}
              >
                {!secretStatus.supabaseSecretKeyPresent
                  ? 'Not set'
                  : secretStatus.supabaseKeyFormat === 'sb_publishable_wrong'
                    ? 'Wrong key type (publishable key pasted)'
                    : 'Configured on server'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">SUPABASE_STORAGE_BUCKET</dt>
              <dd className="font-mono-tabular font-medium text-[#141413]">
                {secretStatus.supabaseBucket || 'creator-images'}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            disabled={checkingHealth === 'supabase'}
            onClick={() => void handleHealthCheck('supabase')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2]"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${checkingHealth === 'supabase' ? 'animate-spin' : ''}`}
            />
            Test Supabase Storage Connection
          </button>
        </section>
      )}

      {/* Telegram Discovery Bot Readiness Card */}
      {diagnostics?.telegram && (
        <section className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-medium text-[#141413]">
                Telegram Creator Discovery Bot
              </h2>
              <p className="text-xs text-[#57534E]">
                Central webhook bot allowing supporters on gratilo.co.ke to browse active creators and open their appreciation links.
              </p>
            </div>
            <span
              className={`inline-flex min-h-[30px] items-center rounded-lg px-3 text-xs font-semibold ${
                diagnostics.telegram.operational
                  ? 'bg-[#1B4332]/10 text-[#1B4332]'
                  : 'border border-[#E5E5E0] text-[#92400E]'
              }`}
            >
              {diagnostics.telegram.operational ? 'Configured' : 'Awaiting Bot Credentials'}
            </span>
          </div>

          <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">TELEGRAM_BOT_TOKEN</dt>
              <dd className={diagnostics.telegram.tokenPresent ? 'font-medium text-[#166534]' : 'font-medium text-[#92400E]'}>
                {diagnostics.telegram.tokenPresent ? 'Configured on server' : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">TELEGRAM_WEBHOOK_SECRET</dt>
              <dd className={diagnostics.telegram.webhookSecretPresent ? 'font-medium text-[#166534]' : 'font-medium text-[#92400E]'}>
                {diagnostics.telegram.webhookSecretPresent ? 'Configured on server' : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <dt className="font-mono-tabular text-[#57534E]">TELEGRAM_BOT_USERNAME</dt>
              <dd className="font-mono-tabular font-medium text-[#141413]">
                {diagnostics.telegram.botUsername ? `@${diagnostics.telegram.botUsername}` : 'Not set'}
              </dd>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <dt className="text-[#57534E]">Webhook URL</dt>
              <dd className="font-mono-tabular text-[11px] text-[#141413] truncate">
                {diagnostics.telegram.webhookUrl}
              </dd>
            </div>
          </dl>

          <button
            type="button"
            disabled={registeringTg || !diagnostics.telegram.tokenPresent || !diagnostics.telegram.webhookSecretPresent}
            onClick={async () => {
              setRegisteringTg(true);
              setError(null);
              setNotice(null);
              try {
                const res = await api.registerTelegramWebhook();
                setNotice(res.description || 'Telegram webhook registered successfully.');
                await load();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setRegisteringTg(false);
              }
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E5E5E0] bg-white px-4 text-xs font-semibold text-[#141413] hover:bg-[#F4F4F2] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${registeringTg ? 'animate-spin' : ''}`} />
            {registeringTg ? 'Registering Telegram Webhook...' : 'Register Telegram Webhook'}
          </button>
        </section>
      )}

      {/* Dynamic Currency Matrix */}
      <section className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white">
        <div className="border-b border-[#ECECE6] px-5 py-4">
          <h2 className="font-display text-lg font-medium text-[#141413]">
            Supported Currencies (ISO 4217)
          </h2>
          <p className="text-xs text-[#57534E]">
            Only enabled currencies approved on your merchant account appear in public creator currency selectors.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead>
              <tr className="border-b border-[#ECECE6] bg-[#FAFAF9] text-xs font-medium text-[#57534E]">
                <th className="px-5 py-3">Currency</th>
                <th className="px-4 py-3">Provider</th>
                <th className="px-4 py-3 text-right">Min · Max</th>
                <th className="px-4 py-3">Processing → Settlement</th>
                <th className="px-5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {currencies.map((cur) => (
                <tr key={cur.id} className="hover:bg-[#FAFAF9]">
                  <td className="px-5 py-3">
                    <span className="font-mono-tabular font-semibold text-[#141413]">
                      {cur.code}
                    </span>{' '}
                    <span className="text-xs text-[#57534E]">
                      {cur.name} ({cur.symbol})
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#57534E]">
                    {getProviderDisplayLabel(cur.providerCode)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-tabular text-xs text-[#141413]">
                    {cur.minAmountMajor.toLocaleString()} – {cur.maxAmountMajor.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono-tabular text-xs text-[#57534E]">
                    {cur.processingCurrency} → {cur.settlementCurrency}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.updateCurrency(cur.id, { isEnabled: !cur.isEnabled });
                        await load();
                      }}
                      className={`min-h-[32px] rounded-lg px-3 text-xs font-medium ${
                        cur.isEnabled
                          ? 'bg-[#1B4332]/10 text-[#1B4332]'
                          : 'border border-[#E5E5E0] text-[#78716C]'
                      }`}
                    >
                      {cur.isEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
