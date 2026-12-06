import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Coffee,
  Gift,
  Heart,
  Lock,
  RefreshCw,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  AppreciationCategoryDTO,
  PublicCreatorPageData,
  PublicProviderDTO,
  SupportedCurrencyDTO,
} from '../../types/index.ts';
import {
  formatMajorAmount,
  formatMinorAmount,
  sortCurrenciesForDisplay,
  validateTipAmount,
} from '../../utils/currency.ts';
import { moderateAppreciationMessage } from '../../utils/validation.ts';
import {
  evaluatePaymentRecoveryAction,
  getProviderDisplayLabel,
} from '../../utils/paymentRecovery.ts';
import {
  CONTRIBUTION_ACKNOWLEDGEMENT_TEXT,
  CONTRIBUTION_CHECKBOX_LABEL,
  CONTRIBUTION_POLICY_SECTIONS,
  CONTRIBUTION_POLICY_VERSION,
} from '../../config/policy.ts';
import {
  initializeTipPayment,
  PaymentInitializeError,
  verifyPaymentByReference,
  type InitializePaymentResponse,
} from '../../services/api.ts';
import { PayPalHostedCheckoutPanel } from './PayPalHostedCheckoutPanel.tsx';
import { CardBankIcon, PayPalLogoIcon } from '../../components/PaymentBrandIcons.tsx';

interface TippingCheckoutCardProps {
  data: PublicCreatorPageData;
  onNavigate: (path: string) => void;
}

type ProviderCode = PublicProviderDTO['code'];

interface SavedCheckoutDraft {
  categoryId: number | null;
  currencyCode: string;
  presetAmount: number;
  customAmountInput: string;
  supporterName: string;
  supporterEmail: string;
  isAnonymous: boolean;
  message: string;
}

interface RecoveryBannerState {
  mode: 'allow_switch' | 'must_check_status' | 'already_completed';
  headline: string;
  detail: string;
  failedProvider: ProviderCode | null;
  previousReference: string | null;
}

function getDraftStorageKey(slug: string): string {
  return `gratilo_tip_draft_${slug}`;
}

function readSavedDraft(slug: string): SavedCheckoutDraft | null {
  try {
    const raw = sessionStorage.getItem(getDraftStorageKey(slug));
    if (!raw) return null;
    return JSON.parse(raw) as SavedCheckoutDraft;
  } catch {
    return null;
  }
}

function saveDraftToSession(slug: string, draft: SavedCheckoutDraft): void {
  try {
    sessionStorage.setItem(getDraftStorageKey(slug), JSON.stringify(draft));
  } catch {
    // ignore storage restrictions
  }
}

function clearSavedDraft(slug: string): void {
  try {
    sessionStorage.removeItem(getDraftStorageKey(slug));
  } catch {
    // ignore
  }
}

function CategoryIcon({ iconKey, active }: { iconKey: string; active: boolean }) {
  const cls = `h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-[#1B4332]'}`;
  switch (iconKey) {
    case 'coffee':
      return <Coffee className={cls} aria-hidden="true" />;
    case 'gift':
      return <Gift className={cls} aria-hidden="true" />;
    case 'sun':
      return <Sun className={cls} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={cls} aria-hidden="true" />;
    default:
      return <Heart className={cls} aria-hidden="true" />;
  }
}

export function TippingCheckoutCard({ data, onNavigate }: TippingCheckoutCardProps) {
  const { creator, categories, providers, currencies, brand } = data;

  const initialRecoveryParams = useMemo(() => {
    const qs = new URLSearchParams(window.location.search);
    const recoverRef = qs.get('recover')?.trim() || null;
    const failedProvider = qs.get('failedProvider')?.trim() as ProviderCode | null;
    const statusParam = qs.get('status')?.trim().toLowerCase() || '';
    return { recoverRef, failedProvider, statusParam };
  }, []);

  const restoredDraft = useMemo(
    () => (initialRecoveryParams.recoverRef ? readSavedDraft(creator.slug) : null),
    [creator.slug, initialRecoveryParams.recoverRef]
  );

  const availableProviders = useMemo(
    () => providers.filter((p) => !p.temporarilyUnavailable),
    [providers]
  );

  const [selectedProvider, setSelectedProvider] = useState<ProviderCode>(() => {
    const pool = availableProviders.length > 0 ? availableProviders : providers;
    if (initialRecoveryParams.recoverRef && initialRecoveryParams.failedProvider) {
      const alt = pool.find(
        (p) => p.code !== initialRecoveryParams.failedProvider
      );
      if (alt) return alt.code;
    }
    return pool[0]?.code || 'paystack';
  });

  const activeProvider = useMemo(
    () => providers.find((p) => p.code === selectedProvider) || providers[0],
    [providers, selectedProvider]
  );

  const providerCurrencies = useMemo(
    () =>
      sortCurrenciesForDisplay(
        currencies.filter((c) => c.providerCode === selectedProvider && c.isEnabled)
      ),
    [currencies, selectedProvider]
  );

  const [selectedCurrencyCode, setSelectedCurrencyCode] = useState<string>(() => {
    if (
      restoredDraft?.currencyCode &&
      providerCurrencies.some((c) => c.code === restoredDraft.currencyCode)
    ) {
      return restoredDraft.currencyCode;
    }
    const preferred = brand.defaultCurrency || 'USD';
    const match = providerCurrencies.find((c) => c.code === preferred);
    return match?.code || providerCurrencies[0]?.code || 'USD';
  });

  useEffect(() => {
    if (!providerCurrencies.some((c) => c.code === selectedCurrencyCode)) {
      const preferred = providerCurrencies.find((c) => c.code === brand.defaultCurrency);
      setSelectedCurrencyCode(preferred?.code || providerCurrencies[0]?.code || 'USD');
    }
  }, [providerCurrencies, selectedCurrencyCode, brand.defaultCurrency]);

  const activeCurrencyRule: SupportedCurrencyDTO | undefined = useMemo(
    () => providerCurrencies.find((c) => c.code === selectedCurrencyCode),
    [providerCurrencies, selectedCurrencyCode]
  );

  const suggestedAmounts = useMemo(() => {
    const code = selectedCurrencyCode;
    const creatorAmounts = creator.suggestedAmounts?.[code];
    if (creatorAmounts && creatorAmounts.length > 0) return creatorAmounts;
    const brandAmounts = brand.defaultSuggestedAmounts?.[code];
    if (brandAmounts && brandAmounts.length > 0) return brandAmounts;
    if (activeCurrencyRule) {
      const min = activeCurrencyRule.minAmountMajor;
      return [min, min * 3, min * 6, min * 10];
    }
    return [500, 1500, 3000, 5000];
  }, [
    selectedCurrencyCode,
    creator.suggestedAmounts,
    brand.defaultSuggestedAmounts,
    activeCurrencyRule,
  ]);

  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(
    restoredDraft?.categoryId ?? categories[0]?.id ?? null
  );
  const [customAmountInput, setCustomAmountInput] = useState<string>(
    restoredDraft?.customAmountInput || ''
  );
  const [selectedPresetAmount, setSelectedPresetAmount] = useState<number>(
    restoredDraft?.presetAmount || suggestedAmounts[1] || suggestedAmounts[0] || 15
  );

  useEffect(() => {
    if (!customAmountInput && !suggestedAmounts.includes(selectedPresetAmount)) {
      setSelectedPresetAmount(suggestedAmounts[1] ?? suggestedAmounts[0] ?? 10);
    }
  }, [suggestedAmounts, customAmountInput, selectedPresetAmount]);

  const [supporterName, setSupporterName] = useState(restoredDraft?.supporterName || '');
  const [supporterEmail, setSupporterEmail] = useState(
    restoredDraft?.supporterEmail || ''
  );
  const [isAnonymous, setIsAnonymous] = useState(Boolean(restoredDraft?.isAnonymous));
  const [message, setMessage] = useState(restoredDraft?.message || '');
  const [acknowledgementAccepted, setAcknowledgementAccepted] = useState(false);
  const [policyModalOpen, setPolicyModalOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [checkingPriorStatus, setCheckingPriorStatus] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [checkoutResult, setCheckoutResult] = useState<InitializePaymentResponse | null>(
    null
  );
  const [hostedTrackedReference, setHostedTrackedReference] = useState<string | null>(
    null
  );

  const [recoveryState, setRecoveryState] = useState<RecoveryBannerState | null>(() => {
    if (!initialRecoveryParams.recoverRef) return null;
    const failedProv = initialRecoveryParams.failedProvider || 'paypal';
    const mappedStatus =
      initialRecoveryParams.statusParam === 'failed' ||
      initialRecoveryParams.statusParam === 'cancelled' ||
      initialRecoveryParams.statusParam === 'pending' ||
      initialRecoveryParams.statusParam === 'succeeded' ||
      initialRecoveryParams.statusParam === 'refunded'
        ? initialRecoveryParams.statusParam
        : 'uncertain';
    const evaluation = evaluatePaymentRecoveryAction({
      failedProvider: failedProv,
      transactionStatus: mappedStatus,
      availableProviders: (availableProviders.length > 0 ? availableProviders : providers).map(
        (p) => p.code
      ),
    });

    if (evaluation.allowNewAttempt) {
      return {
        mode: 'allow_switch',
        headline: evaluation.bannerMessage,
        detail:
          'Your chosen gesture, amount, and note have been preserved below. Pick another payment option when ready.',
        failedProvider: initialRecoveryParams.failedProvider,
        previousReference: initialRecoveryParams.recoverRef,
      };
    }

    return {
      mode:
        evaluation.mode === 'verify_before_retry'
          ? 'must_check_status'
          : 'already_completed',
      headline:
        evaluation.mode === 'verify_before_retry'
          ? 'Checking your previous payment first'
          : 'Payment already confirmed',
      detail: evaluation.bannerMessage,
      failedProvider: initialRecoveryParams.failedProvider,
      previousReference: initialRecoveryParams.recoverRef,
    };
  });

  const activeCategory: AppreciationCategoryDTO | undefined = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId),
    [categories, selectedCategoryId]
  );

  const effectiveAmountMajor = useMemo(() => {
    if (customAmountInput.trim() !== '') {
      const parsed = Number(customAmountInput);
      return Number.isFinite(parsed) ? parsed : NaN;
    }
    return selectedPresetAmount;
  }, [customAmountInput, selectedPresetAmount]);

  const persistDraft = useCallback(() => {
    saveDraftToSession(creator.slug, {
      categoryId: selectedCategoryId,
      currencyCode: selectedCurrencyCode,
      presetAmount: selectedPresetAmount,
      customAmountInput,
      supporterName,
      supporterEmail,
      isAnonymous,
      message,
    });
  }, [
    creator.slug,
    selectedCategoryId,
    selectedCurrencyCode,
    selectedPresetAmount,
    customAmountInput,
    supporterName,
    supporterEmail,
    isAnonymous,
    message,
  ]);

  const handleCategorySelect = (cat: AppreciationCategoryDTO) => {
    setSelectedCategoryId(cat.id);
    setErrorMessage(null);
    if (cat.defaultCurrency === selectedCurrencyCode && cat.suggestedAmountMajor > 0) {
      setCustomAmountInput('');
      setSelectedPresetAmount(cat.suggestedAmountMajor);
    }
  };

  const handlePresetClick = (amt: number) => {
    setSelectedPresetAmount(amt);
    setCustomAmountInput('');
    setErrorMessage(null);
  };

  const handleCheckPriorStatus = async () => {
    const ref = recoveryState?.previousReference;
    if (!ref) return;
    setCheckingPriorStatus(true);
    setErrorMessage(null);
    try {
      const verified = await verifyPaymentByReference(ref);
      const evaluation = evaluatePaymentRecoveryAction({
        failedProvider: verified.providerCode as ProviderCode,
        transactionStatus: verified.status,
        availableProviders: providers.map((p) => p.code),
      });
      if (verified.status === 'succeeded') {
        clearSavedDraft(creator.slug);
        onNavigate(`/payment/callback?reference=${encodeURIComponent(ref)}`);
        return;
      }
      if (evaluation.allowNewAttempt) {
        setRecoveryState({
          mode: 'allow_switch',
          headline: evaluation.bannerMessage,
          detail:
            'Confirmed no charge went through on the previous attempt. Choose another payment option below.',
          failedProvider: verified.providerCode as ProviderCode,
          previousReference: verified.reference,
        });
      } else {
        setRecoveryState({
          mode: 'must_check_status',
          headline: 'Checking your previous payment first',
          detail: evaluation.bannerMessage,
          failedProvider: verified.providerCode as ProviderCode,
          previousReference: verified.reference,
        });
      }
    } catch (err) {
      setErrorMessage(
        (err as Error).message || 'Could not verify the previous payment status.'
      );
    } finally {
      setCheckingPriorStatus(false);
    }
  };

  const handleSwitchProvider = (nextCode: ProviderCode) => {
    setSelectedProvider(nextCode);
    setErrorMessage(null);
    setHostedTrackedReference(null);
    const nextCurrencies = sortCurrenciesForDisplay(
      currencies.filter((c) => c.providerCode === nextCode && c.isEnabled)
    );
    if (!nextCurrencies.some((c) => c.code === selectedCurrencyCode)) {
      const fallbackCurrency = nextCurrencies[0]?.code;
      if (fallbackCurrency) {
        setSelectedCurrencyCode(fallbackCurrency);
      }
    }
  };

  const handleCreateHostedTrackedIntent = async () => {
    setErrorMessage(null);
    if (!acknowledgementAccepted) {
      setErrorMessage(
        'Please confirm the contribution acknowledgement and refund policy before continuing.'
      );
      return;
    }
    if (activeProvider?.temporarilyUnavailable) {
      setErrorMessage(
        activeProvider.unavailableReason ||
          'This payment option is temporarily unavailable.'
      );
      return;
    }
    if (recoveryState?.mode === 'must_check_status') {
      setErrorMessage(
        'Please check the status of your previous payment first so you are not charged twice.'
      );
      return;
    }

    const hostedConfig = activeProvider?.hostedConfig;
    const hostedCurrency =
      hostedConfig?.currencyCode || activeCurrencyRule?.code || 'USD';
    const hostedRule =
      currencies.find(
        (c) => c.providerCode === 'paypal_hosted' && c.code === hostedCurrency
      ) || activeCurrencyRule;

    const amountForIntent =
      hostedConfig?.pricingMode === 'fixed' && hostedConfig.fixedAmountMajor
        ? hostedConfig.fixedAmountMajor
        : Number.isFinite(effectiveAmountMajor) && effectiveAmountMajor > 0
          ? effectiveAmountMajor
          : hostedRule?.minAmountMajor || 5;

    const msgCheck = moderateAppreciationMessage(message);
    if (!msgCheck.allowed) {
      setErrorMessage(msgCheck.reason || 'Please revise your appreciation message.');
      return;
    }

    persistDraft();
    setSubmitting(true);
    try {
      const result = await initializeTipPayment({
        creatorSlug: creator.slug,
        categoryId: activeCategory?.id ?? null,
        categoryName:
          activeCategory?.name || creator.preferredWording || 'Show appreciation',
        amountMajor: amountForIntent,
        currencyCode: hostedCurrency,
        providerCode: 'paypal_hosted',
        supporterName: isAnonymous ? '' : supporterName.trim(),
        supporterEmail: supporterEmail.trim(),
        isAnonymous,
        message: msgCheck.sanitized,
        recoveryFromReference:
          recoveryState?.mode === 'allow_switch'
            ? recoveryState.previousReference || undefined
            : undefined,
        acknowledgementAccepted: true,
        acknowledgementPolicyVersion: CONTRIBUTION_POLICY_VERSION,
      });
      if (result.cancelToken) {
        try {
          sessionStorage.setItem(
            `gratilo_cancel_token_${result.reference}`,
            result.cancelToken
          );
        } catch {
          // ignore
        }
      }
      setHostedTrackedReference(result.reference);
    } catch (err) {
      if (err instanceof PaymentInitializeError && err.requiresStatusCheck) {
        setRecoveryState({
          mode: 'must_check_status',
          headline: 'Checking your previous payment first',
          detail: err.message,
          failedProvider: selectedProvider,
          previousReference: err.reference || recoveryState?.previousReference || null,
        });
      } else {
        setErrorMessage((err as Error).message || 'Could not create reference.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setErrorMessage(null);

    if (selectedProvider === 'paypal_hosted') {
      await handleCreateHostedTrackedIntent();
      return;
    }

    if (!acknowledgementAccepted) {
      setErrorMessage(
        'Please confirm the contribution acknowledgement and refund policy before continuing to payment.'
      );
      return;
    }

    if (activeProvider?.temporarilyUnavailable) {
      setErrorMessage(
        activeProvider.unavailableReason ||
          'This payment option is temporarily unavailable. Please select another payment method.'
      );
      return;
    }

    if (recoveryState?.mode === 'must_check_status') {
      setErrorMessage(
        'Please check the status of your previous payment before starting a new attempt.'
      );
      return;
    }

    if (!activeCurrencyRule) {
      setErrorMessage(
        'No enabled currency is available for the selected payment method.'
      );
      return;
    }

    const amountCheck = validateTipAmount(effectiveAmountMajor, activeCurrencyRule);
    if (!amountCheck.valid || !amountCheck.amountMajor) {
      setErrorMessage(amountCheck.error || 'Please enter a valid amount.');
      return;
    }

    const msgCheck = moderateAppreciationMessage(message);
    if (!msgCheck.allowed) {
      setErrorMessage(msgCheck.reason || 'Please revise your appreciation message.');
      return;
    }

    persistDraft();
    setSubmitting(true);
    try {
      const result = await initializeTipPayment({
        creatorSlug: creator.slug,
        categoryId: activeCategory?.id ?? null,
        categoryName:
          activeCategory?.name || creator.preferredWording || 'Show appreciation',
        amountMajor: amountCheck.amountMajor,
        currencyCode: activeCurrencyRule.code,
        providerCode: selectedProvider,
        supporterName: isAnonymous ? '' : supporterName.trim(),
        supporterEmail: supporterEmail.trim(),
        isAnonymous,
        message: msgCheck.sanitized,
        recoveryFromReference:
          recoveryState?.mode === 'allow_switch'
            ? recoveryState.previousReference || undefined
            : undefined,
        acknowledgementAccepted: true,
        acknowledgementPolicyVersion: CONTRIBUTION_POLICY_VERSION,
      });

      if (result.cancelToken) {
        try {
          sessionStorage.setItem(
            `gratilo_cancel_token_${result.reference}`,
            result.cancelToken
          );
        } catch {
          // ignore
        }
      }

      if (result.authorizationUrl) {
        window.location.assign(result.authorizationUrl);
        return;
      }

      if (!result.reference) {
        setErrorMessage('Could not start checkout right now. Please try again.');
        return;
      }

      setCheckoutResult(result);
    } catch (err) {
      if (err instanceof PaymentInitializeError) {
        if (err.alreadyCompleted && err.reference) {
          onNavigate(`/payment/callback?reference=${encodeURIComponent(err.reference)}`);
          return;
        }
        if (err.requiresStatusCheck) {
          setRecoveryState({
            mode: 'must_check_status',
            headline: 'Checking your previous payment first',
            detail: err.message,
            failedProvider: selectedProvider,
            previousReference: err.reference || recoveryState?.previousReference || null,
          });
          return;
        }
        if (err.recoveryAllowed && providers.length > 1) {
          setRecoveryState({
            mode: 'allow_switch',
            headline:
              "We couldn't complete that payment. You can try another payment option.",
            detail: err.message,
            failedProvider: selectedProvider,
            previousReference: err.reference || null,
          });
          return;
        }
      }
      setErrorMessage((err as Error).message || 'Could not start checkout.');
    } finally {
      setSubmitting(false);
    }
  };

  if (checkoutResult) {
    const resolvedCurrencyCode =
      checkoutResult.currencyCode || activeCurrencyRule?.code || 'USD';
    const resolvedAmountMinor =
      typeof checkoutResult.amountMinor === 'number' &&
      Number.isFinite(checkoutResult.amountMinor)
        ? checkoutResult.amountMinor
        : 0;
    const formattedTotal = formatMinorAmount(
      resolvedAmountMinor,
      resolvedCurrencyCode,
      activeCurrencyRule?.minorUnitDecimals
    );
    const providerLabel = getProviderDisplayLabel(
      checkoutResult.providerCode || selectedProvider
    );

    return (
      <div
        data-testid="checkout-prepared-panel"
        className="rounded-2xl border border-[#E5E5E0] bg-white p-5 sm:p-7 space-y-5"
      >
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1B4332]" />
          <div>
            <h2 className="font-display text-xl font-medium text-[#141413]">
              Checkout Reference Created
            </h2>
            <p className="mt-1 text-sm text-[#57534E]">
              Your {providerLabel} appreciation for {creator.name} has been validated and recorded.
            </p>
          </div>
        </div>

        <dl className="divide-y divide-[#F0EFEA] rounded-xl bg-[#FAFAF9] px-4 py-1 text-sm">
          <div className="flex items-center justify-between py-3">
            <dt className="text-[#57534E]">Recipient</dt>
            <dd className="font-medium text-[#141413]">{creator.name}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[#57534E]">Amount</dt>
            <dd className="font-mono-tabular font-semibold text-[#141413]">
              {formattedTotal} ({resolvedCurrencyCode})
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[#57534E]">Provider</dt>
            <dd className="font-medium text-[#141413]">{providerLabel}</dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[#57534E]">Reference</dt>
            <dd className="font-mono-tabular text-xs font-medium text-[#141413]">
              {checkoutResult.reference}
            </dd>
          </div>
          <div className="flex items-center justify-between py-3">
            <dt className="text-[#57534E]">Status</dt>
            <dd className="text-xs font-medium text-[#92400E]">
              Awaiting server-verified payment
            </dd>
          </div>
        </dl>

        {checkoutResult.notice && (
          <p className="rounded-xl border border-[#E5E5E0] bg-[#F8F8F6] px-4 py-3 text-xs leading-relaxed text-[#57534E]">
            {checkoutResult.notice}
          </p>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={() =>
              onNavigate(
                `/payment/callback?reference=${encodeURIComponent(checkoutResult.reference)}`
              )
            }
            className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#1B4332] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#143326]"
          >
            Check Verification Status
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setCheckoutResult(null)}
            className="inline-flex min-h-[48px] items-center justify-center rounded-xl border border-[#E5E5E0] bg-white px-5 text-sm font-medium text-[#141413] transition-colors hover:bg-[#F4F4F2]"
          >
            Modify
          </button>
        </div>
      </div>
    );
  }

  const displayFormattedAmount =
    activeCurrencyRule && Number.isFinite(effectiveAmountMajor) && effectiveAmountMajor > 0
      ? formatMajorAmount(
          effectiveAmountMajor,
          activeCurrencyRule.code,
          activeCurrencyRule.minorUnitDecimals
        )
      : '';

  const isHostedSelected =
    selectedProvider === 'paypal_hosted' &&
    Boolean(activeProvider?.hostedConfig) &&
    !activeProvider?.temporarilyUnavailable;
  const alternativeProviders = availableProviders.filter(
    (p) => p.code !== (recoveryState?.failedProvider || selectedProvider)
  );
  const hasRestPayPal = availableProviders.some((p) => p.code === 'paypal');
  const hasPaystack = availableProviders.some((p) => p.code === 'paystack');

  return (
    <section
      aria-label={`Send appreciation to ${creator.name}`}
      className="rounded-3xl border border-[#DDD4C4] bg-[#FFFEFC] p-5 sm:p-8 shadow-[0_24px_60px_-28px_rgba(20,30,24,0.16)] space-y-6"
    >
      {/* Header */}
      <div className="space-y-1.5 border-b border-[#EFEAE0] pb-4">
        <div className="inline-flex items-center gap-1.5 rounded-full bg-[#EBF3EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#1B4332]">
          <span>Direct Appreciation</span>
        </div>
        <h2 className="font-display text-2xl sm:text-[26px] font-medium tracking-tight text-[#141413]">
          {creator.preferredWording || `Send ${creator.name} appreciation`}
        </h2>
        {creator.welcomeMessage && (
          <p className="text-sm text-[#57534E] leading-relaxed">
            {creator.welcomeMessage}
          </p>
        )}
      </div>

      {/* Intelligent Payment Recovery Banner (Safe Failover / Duplicate-Charge Guard) */}
      {recoveryState && (
        <div
          role="status"
          data-testid="payment-recovery-banner"
          className={`rounded-xl border p-4 space-y-3 ${
            recoveryState.mode === 'must_check_status'
              ? 'border-[#D97706]/35 bg-[#FFFBEB]'
              : 'border-[#1B4332]/25 bg-[#F4F8F5]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle
              className={`mt-0.5 h-4 w-4 shrink-0 ${
                recoveryState.mode === 'must_check_status'
                  ? 'text-[#B45309]'
                  : 'text-[#1B4332]'
              }`}
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="text-xs sm:text-sm font-semibold text-[#141413]">
                {recoveryState.headline}
              </p>
              <p className="text-xs leading-relaxed text-[#57534E]">
                {recoveryState.detail}
              </p>
            </div>
          </div>

          {recoveryState.mode === 'must_check_status' &&
            recoveryState.previousReference && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={checkingPriorStatus}
                  onClick={() => void handleCheckPriorStatus()}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-3.5 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${checkingPriorStatus ? 'animate-spin' : ''}`}
                  />
                  {checkingPriorStatus
                    ? 'Checking payment status...'
                    : 'Check previous payment status'}
                </button>
              </div>
            )}

          {recoveryState.mode === 'allow_switch' && alternativeProviders.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {alternativeProviders.map((alt) => (
                <button
                  key={alt.code}
                  type="button"
                  data-testid={`recovery-switch-${alt.code}`}
                  onClick={() => handleSwitchProvider(alt.code)}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    selectedProvider === alt.code
                      ? 'border-[#1B4332] bg-[#1B4332] text-white'
                      : 'border-[#1B4332]/30 bg-white text-[#1B4332] hover:bg-[#1B4332]/8'
                  }`}
                >
                  Use{' '}
                  {alt.code === 'paystack'
                    ? 'Card & Bank (Paystack)'
                    : alt.code === 'paypal_hosted'
                      ? 'PayPal Hosted Checkout'
                      : 'PayPal Checkout'}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1. Appreciation Category Selection */}
      {categories.length > 0 && (
        <fieldset className="space-y-2.5">
          <legend className="text-xs font-medium text-[#57534E]">
            Choose a gesture
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {categories.map((cat, idx) => {
              const active = cat.id === selectedCategoryId;
              const isTrailingOdd =
                categories.length % 2 === 1 && idx === categories.length - 1;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => handleCategorySelect(cat)}
                  aria-pressed={active}
                  className={`flex min-h-[48px] items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
                    isTrailingOdd ? 'col-span-2' : ''
                  } ${
                    active
                      ? 'border-[#1B4332] bg-[#1B4332] text-white'
                      : 'border-[#E5E5E0] bg-[#FAFAF9] text-[#141413] hover:border-[#C6C4BC] hover:bg-white'
                  }`}
                >
                  <CategoryIcon iconKey={cat.iconKey} active={active} />
                  <span className="text-xs sm:text-sm font-medium leading-tight truncate">
                    {cat.name}
                  </span>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {/* 2. Currency & Amount Selection (shown for dynamic routes; simplified for fixed-price hosted route) */}
      {!isHostedSelected && (
        <div className="space-y-3.5">
          {providerCurrencies.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#57534E]">Currency</span>
                {activeCurrencyRule && (
                  <span className="text-xs text-[#78716C]">
                    {activeCurrencyRule.name}
                  </span>
                )}
              </div>
              <div
                role="group"
                aria-label="Select currency"
                data-testid="currency-selector"
                className={`grid gap-1.5 rounded-xl bg-[#F4F4F2] p-1 ${
                  providerCurrencies.length === 4
                    ? 'grid-cols-4'
                    : providerCurrencies.length === 3
                      ? 'grid-cols-3'
                      : providerCurrencies.length === 1
                        ? 'grid-cols-1'
                        : 'grid-cols-2'
                }`}
              >
                {providerCurrencies.map((cur) => {
                  const active = cur.code === selectedCurrencyCode;
                  return (
                    <button
                      key={`${cur.providerCode}-${cur.code}`}
                      type="button"
                      data-currency={cur.code}
                      aria-label={`${cur.code} — ${cur.name}`}
                      onClick={() => {
                        setSelectedCurrencyCode(cur.code);
                        setCustomAmountInput('');
                        setErrorMessage(null);
                      }}
                      aria-pressed={active}
                      className={`flex min-h-[42px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-mono-tabular font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
                        active
                          ? 'bg-[#1B4332] text-white shadow-xs'
                          : 'text-[#57534E] hover:bg-white/70 hover:text-[#141413]'
                      }`}
                    >
                      <span className={active ? 'text-white/85' : 'text-[#78716C]'}>
                        {cur.symbol}
                      </span>
                      <span>{cur.code}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="custom-amount-input"
              className="block text-xs font-medium text-[#57534E]"
            >
              Select amount
            </label>

            {/* Suggested amount quick-pick grid */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {suggestedAmounts.slice(0, 4).map((amt) => {
                const isSelected =
                  customAmountInput.trim() === '' && selectedPresetAmount === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => handlePresetClick(amt)}
                    aria-pressed={isSelected}
                    className={`min-h-[46px] rounded-xl border px-3 text-sm font-mono-tabular font-semibold transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
                      isSelected
                        ? 'border-[#1B4332] bg-[#1B4332]/8 text-[#1B4332]'
                        : 'border-[#E5E5E0] bg-white text-[#141413] hover:border-[#B8B6AE]'
                    }`}
                  >
                    {activeCurrencyRule
                      ? formatMajorAmount(
                          amt,
                          activeCurrencyRule.code,
                          activeCurrencyRule.minorUnitDecimals
                        )
                      : amt}
                  </button>
                );
              })}
            </div>

            {/* Custom amount input */}
            <div className="space-y-1.5">
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono-tabular text-sm font-medium text-[#57534E]"
                >
                  {activeCurrencyRule?.symbol || selectedCurrencyCode}
                </span>
                <input
                  id="custom-amount-input"
                  type="number"
                  inputMode="decimal"
                  step={activeCurrencyRule?.minorUnitDecimals === 0 ? '1' : 'any'}
                  min={0}
                  value={customAmountInput}
                  onChange={(e) => {
                    setCustomAmountInput(e.target.value);
                    setErrorMessage(null);
                  }}
                  placeholder="Or enter a custom amount"
                  className="min-h-[48px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] pl-14 pr-14 font-mono-tabular text-sm text-[#141413] placeholder:font-sans placeholder:text-[#8C877F] focus:border-[#1B4332] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
                />
                <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono-tabular text-xs font-medium text-[#57534E]">
                  {selectedCurrencyCode}
                </span>
              </div>
              {activeCurrencyRule && (
                <p className="font-mono-tabular text-[11px] text-[#78716C]">
                  Range:{' '}
                  {formatMajorAmount(
                    activeCurrencyRule.minAmountMajor,
                    activeCurrencyRule.code,
                    activeCurrencyRule.minorUnitDecimals
                  )}{' '}
                  –{' '}
                  {formatMajorAmount(
                    activeCurrencyRule.maxAmountMajor,
                    activeCurrencyRule.code,
                    activeCurrencyRule.minorUnitDecimals
                  )}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. Optional Supporter Details & Personal Message */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[#57534E]">
            Your details (optional)
          </span>
          <label className="inline-flex min-h-[32px] cursor-pointer items-center gap-2 text-xs text-[#57534E]">
            <input
              type="checkbox"
              checked={isAnonymous}
              onChange={(e) => setIsAnonymous(e.target.checked)}
              className="h-4 w-4 rounded border-[#D6D3CD] accent-[#1B4332]"
            />
            Send anonymously
          </label>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <label htmlFor="supporter-name" className="sr-only">
              Your name (optional)
            </label>
            <input
              id="supporter-name"
              type="text"
              maxLength={80}
              disabled={isAnonymous}
              value={isAnonymous ? '' : supporterName}
              onChange={(e) => setSupporterName(e.target.value)}
              placeholder={isAnonymous ? 'Sending anonymously' : 'Your name (optional)'}
              className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm text-[#141413] placeholder:text-[#8C877F] focus:border-[#1B4332] focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            />
          </div>
          <div>
            <label htmlFor="supporter-email" className="sr-only">
              Email for receipt (optional)
            </label>
            <input
              id="supporter-email"
              type="email"
              maxLength={120}
              value={supporterEmail}
              onChange={(e) => setSupporterEmail(e.target.value)}
              placeholder="Email for receipt (optional)"
              className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm text-[#141413] placeholder:text-[#8C877F] focus:border-[#1B4332] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="appreciation-message"
              className="text-xs font-medium text-[#57534E]"
            >
              Personal note (optional)
            </label>
            <span className="font-mono-tabular text-[11px] text-[#8C877F]">
              {message.length}/280
            </span>
          </div>
          <textarea
            id="appreciation-message"
            rows={2}
            maxLength={280}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setErrorMessage(null);
            }}
            placeholder="Hope you have a beautiful day..."
            className="w-full resize-none rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 py-3 text-sm text-[#141413] placeholder:text-[#8C877F] focus:border-[#1B4332] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1B4332]/15"
          />
        </div>
      </div>

      {/* 4. Payment Method Selection (PayPal REST, Paystack, PayPal Hosted) */}
      {providers.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-xs font-medium text-[#57534E]">
            Payment method
          </legend>
          <div
            data-testid="payment-method-selector"
            className={`grid gap-2 ${
              providers.length === 1 ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {providers.map((provider, idx) => {
              const active = selectedProvider === provider.code && !provider.temporarilyUnavailable;
              const isPaused = Boolean(provider.temporarilyUnavailable);
              const isPayPal = provider.code === 'paypal' || provider.code === 'paypal_hosted';
              const isTrailingOdd =
                providers.length % 2 === 1 && idx === providers.length - 1;
              const title =
                provider.code === 'paystack'
                  ? 'Card & Bank'
                  : provider.code === 'paypal_hosted'
                    ? 'PayPal Hosted'
                    : 'PayPal';
              const subtitle = isPaused
                ? 'Temporarily paused during verification'
                : provider.code === 'paystack'
                  ? 'Visa, Mastercard & Bank · USD, EUR, GBP & KES'
                  : provider.code === 'paypal_hosted'
                    ? `Direct PayPal checkout · ${provider.hostedConfig?.currencyCode || 'USD'}`
                    : 'PayPal Wallet & Card · USD, EUR & GBP';

              return (
                <button
                  key={provider.code}
                  type="button"
                  data-provider={provider.code}
                  disabled={isPaused}
                  onClick={() => {
                    if (!isPaused) handleSwitchProvider(provider.code);
                  }}
                  aria-pressed={active}
                  className={`flex min-h-[64px] items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] ${
                    isTrailingOdd ? 'sm:col-span-2' : ''
                  } ${
                    isPaused
                      ? 'cursor-not-allowed border-[#E4DDD0] bg-[#FAF7F1] opacity-85'
                      : active
                        ? 'border-[#1B4332] bg-[#EBF3EE]/70 ring-2 ring-[#1B4332]/15 shadow-2xs'
                        : 'border-[#DFD7C8] bg-[#FFFEFC] hover:border-[#C6BEB0]'
                  }`}
                >
                  {isPayPal ? (
                    <PayPalLogoIcon className="h-9 w-9" />
                  ) : (
                    <CardBankIcon className="h-9 w-9" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs sm:text-sm font-semibold text-[#141413]">
                        {title}
                      </span>
                      {isPaused ? (
                        <span className="rounded-full border border-[#D97706]/30 bg-[#FEF3C7]/70 px-2 py-0.5 text-[10px] font-semibold text-[#92400E]">
                          Paused
                        </span>
                      ) : active ? (
                        <span className="rounded-full bg-[#1B4332] px-2 py-0.5 text-[10px] font-semibold text-white">
                          Active
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[11px] text-[#57534E] truncate">{subtitle}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      {/* 4b. Mandatory Contribution Acknowledgement & Non-Refundable Policy */}
      <div
        data-testid="contribution-acknowledgement-box"
        className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-4 space-y-3"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-semibold text-[#141413]">
            Contribution Acknowledgement
          </p>
          <button
            type="button"
            onClick={() => setPolicyModalOpen(true)}
            className="text-[11px] font-semibold text-[#1B4332] underline underline-offset-2 hover:text-[#143326] shrink-0"
          >
            Contribution &amp; Refund Policy
          </button>
        </div>

        <p className="text-xs leading-relaxed text-[#57534E]">
          {CONTRIBUTION_ACKNOWLEDGEMENT_TEXT}
        </p>

        <label
          htmlFor="contribution-acknowledgement-checkbox"
          className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[#E5E5E0] bg-white p-3 text-xs font-medium text-[#141413] hover:border-[#C6C4BC]"
        >
          <input
            id="contribution-acknowledgement-checkbox"
            data-testid="acknowledgement-checkbox"
            type="checkbox"
            checked={acknowledgementAccepted}
            onChange={(e) => {
              setAcknowledgementAccepted(e.target.checked);
              if (e.target.checked) setErrorMessage(null);
            }}
            className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#D6D3CD] accent-[#1B4332]"
          />
          <span className="leading-snug">{CONTRIBUTION_CHECKBOX_LABEL}</span>
        </label>
      </div>

      {/* Error banner */}
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
        >
          {errorMessage}
        </div>
      )}

      {/* 5. Checkout Action Area */}
      {isHostedSelected && activeProvider?.hostedConfig ? (
        <PayPalHostedCheckoutPanel
          creatorName={creator.name}
          hostedConfig={activeProvider.hostedConfig}
          selectedAmountMajor={effectiveAmountMajor}
          selectedCurrencyCode={selectedCurrencyCode}
          submittingIntent={submitting}
          acknowledgementAccepted={acknowledgementAccepted}
          trackedReference={hostedTrackedReference}
          onCreateTrackedIntent={handleCreateHostedTrackedIntent}
          onSwitchToCustomPayPal={
            hasRestPayPal ? () => handleSwitchProvider('paypal') : undefined
          }
          onSwitchToPaystack={
            hasPaystack ? () => handleSwitchProvider('paystack') : undefined
          }
          onCheckStatus={(ref) =>
            onNavigate(`/payment/callback?reference=${encodeURIComponent(ref)}`)
          }
        />
      ) : (
        <div className="space-y-3 border-t border-[#F0EFEA] pt-4">
          {displayFormattedAmount && activeCurrencyRule && (
            <div
              data-testid="checkout-amount-summary"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAFAF9] px-3.5 py-2.5"
            >
              <span className="text-xs font-medium text-[#141413]">
                You&apos;re sending {displayFormattedAmount} {activeCurrencyRule.code}
              </span>
              <span className="text-xs text-[#57534E]">for {creator.name}</span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={
              submitting ||
              !acknowledgementAccepted ||
              !activeCurrencyRule ||
              Boolean(activeProvider?.temporarilyUnavailable) ||
              recoveryState?.mode === 'must_check_status'
            }
            data-testid="checkout-submit-btn"
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#1B4332] px-6 text-sm sm:text-base font-semibold text-white transition-all duration-150 hover:bg-[#143326] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] focus-visible:ring-offset-2"
          >
            <span>
              {submitting
                ? 'Preparing secure checkout...'
                : !acknowledgementAccepted
                  ? 'Accept contribution policy above to continue'
                  : displayFormattedAmount && activeCurrencyRule
                    ? `Continue to send ${displayFormattedAmount} ${activeCurrencyRule.code}`
                    : 'Continue to payment'}
            </span>
            {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
          </button>

          <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-[#78716C]">
            <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>
              Secure checkout · No hidden fees added by {brand.siteName}
            </span>
          </p>
        </div>
      )}

      {/* Contribution & Refund Policy Modal */}
      {policyModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Contribution Acknowledgement and Refund Policy"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPolicyModalOpen(false);
          }}
        >
          <div className="max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#ECECE6] pb-3">
              <div>
                <h3 className="font-display text-lg font-medium text-[#141413]">
                  Contribution &amp; Refund Policy
                </h3>
                <p className="font-mono-tabular text-[11px] text-[#78716C]">
                  Version {CONTRIBUTION_POLICY_VERSION}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPolicyModalOpen(false)}
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
              >
                Close
              </button>
            </div>
            <div className="space-y-3.5 text-xs leading-relaxed text-[#44403C]">
              {CONTRIBUTION_POLICY_SECTIONS.map((sec) => (
                <div key={sec.title} className="space-y-1">
                  <p className="font-semibold text-[#141413]">{sec.title}</p>
                  <p>{sec.body}</p>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between border-t border-[#ECECE6] pt-3">
              <a
                href="/policy"
                onClick={(e) => {
                  e.preventDefault();
                  setPolicyModalOpen(false);
                  onNavigate('/policy');
                }}
                className="text-xs font-semibold text-[#1B4332] underline underline-offset-2"
              >
                Open full policy page
              </a>
              <button
                type="button"
                onClick={() => setPolicyModalOpen(false)}
                className="min-h-[38px] rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
