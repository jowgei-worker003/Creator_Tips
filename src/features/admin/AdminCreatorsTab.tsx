import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  Copy,
  ExternalLink,
  GripVertical,
  Image as ImageIcon,
  Pencil,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AdminCreatorDTO, AuthActorDTO } from '../../types/index.ts';
import { ResilientImage } from '../../components/ResilientImage.tsx';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_CREATOR_IMAGES,
  MAX_IMAGE_SIZE_BYTES,
  normalizeSlug,
} from '../../utils/validation.ts';

interface AdminCreatorsTabProps {
  actor: AuthActorDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
  onNavigate: (path: string) => void;
  onOpenCreatorAnalytics?: (creatorId: number) => void;
}

interface PendingImageStage {
  mode: 'add' | 'replace';
  targetImageId?: number;
  file: File;
  previewUrl: string;
  altText: string;
  makePrimary: boolean;
}

interface CreatorFormState {
  name: string;
  slug: string;
  shortIntro: string;
  bio: string;
  welcomeMessage: string;
  preferredWording: string;
  status: 'active' | 'inactive' | 'archived';
  telegram: string;
  instagram: string;
  website: string;
  kesAmounts: string;
  usdAmounts: string;
  hostedButtonId: string;
  hostedPaymentUrl: string;
  hostedPricingMode: 'fixed' | 'customer_set';
  hostedFixedAmountMajor: string;
}

const EMPTY_FORM: CreatorFormState = {
  name: '',
  slug: '',
  shortIntro: '',
  bio: '',
  welcomeMessage: '',
  preferredWording: 'Send appreciation',
  status: 'active',
  telegram: '',
  instagram: '',
  website: '',
  kesAmounts: '500, 1500, 3000, 5000',
  usdAmounts: '5, 15, 30, 50',
  hostedButtonId: '',
  hostedPaymentUrl: '',
  hostedPricingMode: 'customer_set',
  hostedFixedAmountMajor: '',
};

function parseAmountCsv(input: string): number[] | undefined {
  const nums = input
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0)
    .slice(0, 6);
  return nums.length > 0 ? nums : undefined;
}

export function AdminCreatorsTab({
  actor,
  api,
  onNavigate,
  onOpenCreatorAnalytics,
}: AdminCreatorsTabProps) {
  const [creators, setCreators] = useState<AdminCreatorDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive' | 'archived'>('all');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);

  // Create / Edit Modal
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCreator, setEditingCreator] = useState<AdminCreatorDTO | null>(null);
  const [form, setForm] = useState<CreatorFormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [slugCheck, setSlugCheck] = useState<{
    checking: boolean;
    available: boolean | null;
    reason?: string;
  }>({ checking: false, available: null });

  // Image Manager Modal
  const [imageModalCreator, setImageModalCreator] = useState<AdminCreatorDTO | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [pendingStage, setPendingStage] = useState<PendingImageStage | null>(null);
  const [confirmDeleteImg, setConfirmDeleteImg] = useState<{
    id: number;
    altText: string;
    isPrimary: boolean;
  } | null>(null);
  const [deletingImage, setDeletingImage] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const [replacingImageId, setReplacingImageId] = useState<number | null>(null);

  const canCreate = actor.role === 'owner' || actor.permissions.canCreateCreators;
  const canEdit = actor.role === 'owner' || actor.permissions.canEditCreators;
  const canManageImages = actor.role === 'owner' || actor.permissions.canManageImages;
  const canViewFinance = actor.role === 'owner' || actor.permissions.canViewTransactions;
  const canDelete = actor.role === 'owner';

  const clearPendingStage = useCallback(() => {
    setPendingStage((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (pendingStage?.previewUrl) {
        URL.revokeObjectURL(pendingStage.previewUrl);
      }
    };
  }, [pendingStage]);

  const loadCreators = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCreators();
      setCreators(res.creators);
      setImageModalCreator((prev) =>
        prev ? res.creators.find((c) => c.id === prev.id) || null : null
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void loadCreators();
  }, [loadCreators]);

  useEffect(() => {
    if (!editorOpen) {
      setSlugCheck({ checking: false, available: null });
      return;
    }
    const clean = normalizeSlug(form.slug);
    if (clean.length < 2) {
      setSlugCheck({ checking: false, available: null });
      return;
    }
    let active = true;
    setSlugCheck((prev) => ({ ...prev, checking: true }));
    const timer = window.setTimeout(() => {
      api
        .checkCreatorSlug(clean, editingCreator?.id)
        .then((res) => {
          if (!active) return;
          setSlugCheck({
            checking: false,
            available: res.available,
            reason: res.reason,
          });
        })
        .catch(() => {
          if (active) setSlugCheck({ checking: false, available: null });
        });
    }, 260);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [api, editorOpen, form.slug, editingCreator?.id]);

  const openCreateModal = () => {
    setEditingCreator(null);
    setForm(EMPTY_FORM);
    setEditorOpen(true);
    setError(null);
  };

  const openEditModal = (creator: AdminCreatorDTO) => {
    setEditingCreator(creator);
    setForm({
      name: creator.name,
      slug: creator.slug,
      shortIntro: creator.shortIntro,
      bio: creator.bio || '',
      welcomeMessage: creator.welcomeMessage || '',
      preferredWording: creator.preferredWording || `Send ${creator.name} appreciation`,
      status: creator.status,
      telegram: creator.socialLinksJson?.telegram || '',
      instagram: creator.socialLinksJson?.instagram || '',
      website: creator.socialLinksJson?.website || '',
      kesAmounts: creator.suggestedAmountsJson?.KES?.join(', ') || '500, 1500, 3000, 5000',
      usdAmounts: creator.suggestedAmountsJson?.USD?.join(', ') || '5, 15, 30, 50',
      hostedButtonId: creator.paypalHostedConfigJson?.hostedButtonId || '',
      hostedPaymentUrl: creator.paypalHostedConfigJson?.hostedPaymentUrl || '',
      hostedPricingMode:
        creator.paypalHostedConfigJson?.pricingMode === 'fixed'
          ? 'fixed'
          : 'customer_set',
      hostedFixedAmountMajor:
        creator.paypalHostedConfigJson?.fixedAmountMajor != null
          ? String(creator.paypalHostedConfigJson.fixedAmountMajor)
          : '',
    });
    setEditorOpen(true);
    setError(null);
  };

  const handleSaveCreator = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);

    const suggestedAmountsJson: Record<string, number[]> = {};
    const kes = parseAmountCsv(form.kesAmounts);
    const usd = parseAmountCsv(form.usdAmounts);
    if (kes) suggestedAmountsJson.KES = kes;
    if (usd) suggestedAmountsJson.USD = usd;

    const cleanHostedButtonId = form.hostedButtonId.trim();
    const cleanHostedUrl = form.hostedPaymentUrl.trim();
    const existingCreatorQr =
      editingCreator?.paypalHostedConfigJson?.qrCodeImageUrl || null;
    const fixedAmt = form.hostedFixedAmountMajor.trim()
      ? Number(form.hostedFixedAmountMajor)
      : null;

    const paypalHostedConfigJson =
      cleanHostedButtonId || cleanHostedUrl || existingCreatorQr
        ? {
            enabled: true,
            hostedButtonId: cleanHostedButtonId || undefined,
            hostedPaymentUrl: cleanHostedUrl || undefined,
            pricingMode: form.hostedPricingMode,
            fixedAmountMajor:
              form.hostedPricingMode === 'fixed' && fixedAmt && Number.isFinite(fixedAmt)
                ? fixedAmt
                : null,
            qrCodeImageUrl: existingCreatorQr,
          }
        : null;

    const payload = {
      name: form.name.trim(),
      slug: normalizeSlug(form.slug),
      shortIntro: form.shortIntro.trim(),
      bio: form.bio.trim(),
      welcomeMessage: form.welcomeMessage.trim(),
      preferredWording: form.preferredWording.trim() || `Send ${form.name.trim()} appreciation`,
      status: form.status,
      suggestedAmountsJson:
        Object.keys(suggestedAmountsJson).length > 0 ? suggestedAmountsJson : null,
      socialLinksJson: {
        telegram: form.telegram.trim() || undefined,
        instagram: form.instagram.trim() || undefined,
        website: form.website.trim() || undefined,
      },
      paypalHostedConfigJson,
    };

    try {
      if (editingCreator) {
        await api.updateCreator(editingCreator.id, payload);
        setNotice(`Updated ${payload.name}'s profile.`);
        setEditorOpen(false);
        await loadCreators();
      } else {
        const res = await api.createCreator(payload);
        setNotice(`Created ${res.creator.name} (/${res.creator.slug}). Upload a profile photo and gallery images below.`);
        setEditorOpen(false);
        await loadCreators();
        if (canManageImages) {
          clearPendingStage();
          setConfirmDeleteImg(null);
          setImageModalCreator(res.creator);
        }
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (creator: AdminCreatorDTO) => {
    const nextStatus = creator.status === 'active' ? 'inactive' : 'active';
    try {
      await api.updateCreator(creator.id, { status: nextStatus });
      setNotice(
        `${creator.name} is now ${nextStatus}. ${
          nextStatus === 'inactive' ? 'New tipping attempts are immediately blocked.' : ''
        }`
      );
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleArchiveOrRestore = async (creator: AdminCreatorDTO) => {
    try {
      if (creator.status === 'archived' || creator.deletedAt) {
        await api.updateCreator(creator.id, { restore: true });
        setNotice(`Restored ${creator.name}.`);
      } else {
        await api.updateCreator(creator.id, { status: 'archived' });
        setNotice(`Archived ${creator.name}. Historical transactions remain preserved.`);
      }
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleDeleteCreator = async (creator: AdminCreatorDTO) => {
    try {
      const outcome = await api.deleteCreator(creator.id);
      setNotice(outcome.reason);
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCopyLink = async (creator: AdminCreatorDTO) => {
    const url = `${window.location.origin}/${creator.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(creator.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setNotice(`Creator URL: ${url}`);
    }
  };

  // Image Manager handlers — Stage preview first before saving
  const stageFileForPreview = (
    file: File,
    mode: 'add' | 'replace',
    targetImageId?: number
  ) => {
    if (!imageModalCreator) return;
    if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type.toLowerCase())) {
      setError('Only JPEG, PNG, and WebP images are supported.');
      return;
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setError('Image file exceeds the 5 MB limit. Please pick a smaller file.');
      return;
    }
    setError(null);
    clearPendingStage();
    const existingTarget = targetImageId
      ? imageModalCreator.images.find((i) => i.id === targetImageId)
      : null;
    setPendingStage({
      mode,
      targetImageId,
      file,
      previewUrl: URL.createObjectURL(file),
      altText: existingTarget?.altText || `${imageModalCreator.name} portrait`,
      makePrimary: mode === 'add' && imageModalCreator.images.length === 0,
    });
  };

  const handleSelectAddImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stageFileForPreview(file, 'add');
  };

  const handleSelectReplaceImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !replacingImageId) return;
    stageFileForPreview(file, 'replace', replacingImageId);
    setReplacingImageId(null);
  };

  const handleSaveStagedImage = async () => {
    if (!pendingStage || !imageModalCreator) return;
    setUploadingImage(true);
    setError(null);
    try {
      if (pendingStage.mode === 'replace' && pendingStage.targetImageId) {
        await api.replaceCreatorImage(
          imageModalCreator.id,
          pendingStage.targetImageId,
          pendingStage.file,
          pendingStage.altText.trim() || `${imageModalCreator.name} portrait`
        );
        setNotice('Photograph replaced and saved.');
      } else {
        await api.uploadCreatorImage(
          imageModalCreator.id,
          pendingStage.file,
          pendingStage.altText.trim() || `${imageModalCreator.name} portrait`,
          pendingStage.makePrimary
        );
        setNotice('Photograph uploaded and saved.');
      }
      clearPendingStage();
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setUploadingImage(false);
    }
  };

  const handleConfirmDeleteImage = async () => {
    if (!imageModalCreator || !confirmDeleteImg) return;
    setDeletingImage(true);
    setError(null);
    try {
      await api.deleteImage(imageModalCreator.id, confirmDeleteImg.id);
      setConfirmDeleteImg(null);
      setNotice('Photograph permanently removed.');
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeletingImage(false);
    }
  };

  const handleMoveImage = async (fromIdx: number, toIdx: number) => {
    if (!imageModalCreator) return;
    const list = [...imageModalCreator.images];
    if (toIdx < 0 || toIdx >= list.length || fromIdx === toIdx) return;
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    try {
      await api.reorderImages(
        imageModalCreator.id,
        list.map((img) => img.id)
      );
      await loadCreators();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filteredCreators = creators.filter((c) => {
    if (statusFilter !== 'all' && c.status !== statusFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        c.name.toLowerCase().includes(q) ||
        c.slug.toLowerCase().includes(q) ||
        c.shortIntro.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium text-[#141413]">
            Creators
          </h1>
          <p className="text-xs text-[#57534E]">
            Manage individual creator links, biographies, active state, and up to {MAX_CREATOR_IMAGES} photographs per creator.
          </p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#1B4332] px-5 text-sm font-semibold text-white hover:bg-[#143326] whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            ADD NEW CREATOR
          </button>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-[#1B4332]/20 bg-[#F0FDF4] px-4 py-3 text-xs font-medium text-[#166534]">
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Search & Status Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <input
          type="search"
          aria-label="Search creators"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by creator name or slug..."
          className="min-h-[42px] w-full sm:w-72 rounded-xl border border-[#E5E5E0] bg-white px-3.5 text-sm text-[#141413] placeholder:text-[#8C877F] focus:border-[#1B4332] focus:outline-none"
        />
        <div className="inline-flex items-center gap-1 rounded-lg bg-[#EFEFEA] p-1">
          {(['all', 'active', 'inactive', 'archived'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`min-h-[34px] rounded-md px-3 text-xs font-medium capitalize transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-white text-[#141413] shadow-xs'
                  : 'text-[#57534E] hover:text-[#141413]'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Creators List */}
      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-xl border border-[#E5E5E0] bg-white" />
          ))}
        </div>
      ) : filteredCreators.length === 0 ? (
        <div className="rounded-xl border border-[#E5E5E0] bg-white p-8 text-center text-sm text-[#57534E]">
          No creators match this filter.
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {filteredCreators.map((creator) => {
            const primary = creator.images[0] || null;
            return (
              <article
                key={creator.id}
                className="flex flex-col justify-between rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4"
              >
                <div className="flex items-start gap-4">
                  <ResilientImage
                    src={primary?.url}
                    alt={primary?.altText || creator.name}
                    fallbackLabel={creator.name}
                    className="h-20 w-20 shrink-0 rounded-xl border border-[#E5E5E0]"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-lg font-medium text-[#141413] truncate">
                        {creator.name}
                      </h2>
                      <span
                        className={`text-xs font-medium capitalize shrink-0 ${
                          creator.status === 'active'
                            ? 'text-[#166534]'
                            : creator.status === 'inactive'
                              ? 'text-[#92400E]'
                              : 'text-[#78716C]'
                        }`}
                      >
                        {creator.status}
                      </span>
                    </div>
                    <p className="font-mono-tabular text-xs text-[#57534E] truncate">
                      /{creator.slug} · {creator.images.length}/{MAX_CREATOR_IMAGES} photos
                    </p>
                    <p className="line-clamp-2 text-xs leading-relaxed text-[#57534E]">
                      {creator.shortIntro}
                    </p>
                  </div>
                </div>

                {/* Action bar */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#F0EFEA] pt-3">
                  <button
                    type="button"
                    onClick={() => void handleCopyLink(creator)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    {copiedId === creator.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#1B4332]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        Copy link
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigate(`/${creator.slug}`)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    Preview
                  </button>

                  {canManageImages && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        clearPendingStage();
                        setConfirmDeleteImg(null);
                        setImageModalCreator(creator);
                      }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Photos ({creator.images.length}/{MAX_CREATOR_IMAGES})
                    </button>
                  )}

                  {canViewFinance && onOpenCreatorAnalytics && (
                    <button
                      type="button"
                      onClick={() => onOpenCreatorAnalytics(creator.id)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#1B4332] hover:bg-[#F4F4F2]"
                    >
                      <BarChart3 className="h-3.5 w-3.5" />
                      Analytics
                    </button>
                  )}

                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditModal(creator)}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit
                      </button>

                      {creator.status !== 'archived' && (
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(creator)}
                          className="inline-flex min-h-[36px] items-center rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                        >
                          {creator.status === 'active' ? 'Unpublish' : 'Publish'}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleArchiveOrRestore(creator)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                      >
                        {creator.status === 'archived' ? (
                          <>
                            <RotateCcw className="h-3.5 w-3.5" />
                            Restore
                          </>
                        ) : (
                          <>
                            <Archive className="h-3.5 w-3.5" />
                            Archive
                          </>
                        )}
                      </button>
                    </>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteCreator(creator)}
                      aria-label={`Delete ${creator.name}`}
                      className="ml-auto inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Create / Edit Creator Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingCreator ? `Edit ${editingCreator.name}` : 'Add new creator'}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#ECECE6] pb-3">
              <h2 className="font-display text-xl font-medium text-[#141413]">
                {editingCreator ? `Edit ${editingCreator.name}` : 'Add New Creator'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close creator form"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCreator} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="creator-name" className="text-xs font-medium text-[#57534E]">
                    Creator name *
                  </label>
                  <input
                    id="creator-name"
                    required
                    value={form.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        name: nextName,
                        slug: !editingCreator ? normalizeSlug(nextName) : prev.slug,
                      }));
                    }}
                    placeholder="e.g. Sarah"
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="creator-slug" className="text-xs font-medium text-[#57534E]">
                    Unique link slug *
                  </label>
                  <input
                    id="creator-slug"
                    required
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: normalizeSlug(e.target.value) })}
                    placeholder="sarah"
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 font-mono-tabular text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                  <p className="font-mono-tabular text-[11px] text-[#78716C] truncate">
                    https://gratilo.co.ke/{form.slug || 'creator'}
                  </p>
                  {slugCheck.checking ? (
                    <p className="text-[11px] text-[#78716C]">Checking link availability...</p>
                  ) : slugCheck.available === true ? (
                    <p className="text-[11px] font-medium text-[#166534]">
                      Link /{form.slug} is available
                    </p>
                  ) : slugCheck.available === false ? (
                    <p className="text-[11px] font-medium text-[#B91C1C]">
                      {slugCheck.reason || `/${form.slug} is unavailable`}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="creator-intro" className="text-xs font-medium text-[#57534E]">
                  Short introduction * (shown near name &amp; Telegram preview)
                </label>
                <textarea
                  id="creator-intro"
                  required
                  rows={2}
                  maxLength={260}
                  value={form.shortIntro}
                  onChange={(e) => setForm({ ...form, shortIntro: e.target.value })}
                  placeholder="A warm 1-2 sentence introduction..."
                  className="w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 py-2.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="creator-bio" className="text-xs font-medium text-[#57534E]">
                  Full biography (shown below tipping card)
                </label>
                <textarea
                  id="creator-bio"
                  rows={3}
                  value={form.bio}
                  onChange={(e) => setForm({ ...form, bio: e.target.value })}
                  className="w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 py-2.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="creator-wording" className="text-xs font-medium text-[#57534E]">
                    Preferred appreciation heading
                  </label>
                  <input
                    id="creator-wording"
                    value={form.preferredWording}
                    onChange={(e) => setForm({ ...form, preferredWording: e.target.value })}
                    placeholder="Send Sarah appreciation"
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="creator-status" className="text-xs font-medium text-[#57534E]">
                    Page status
                  </label>
                  <select
                    id="creator-status"
                    value={form.status}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        status: e.target.value as 'active' | 'inactive' | 'archived',
                      })
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  >
                    <option value="active">Active (accepting tips)</option>
                    <option value="inactive">Inactive (tips paused)</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="creator-welcome" className="text-xs font-medium text-[#57534E]">
                  Welcome message (optional)
                </label>
                <input
                  id="creator-welcome"
                  value={form.welcomeMessage}
                  onChange={(e) => setForm({ ...form, welcomeMessage: e.target.value })}
                  placeholder="So glad you stopped by — leave a little note if you'd like."
                  className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <label htmlFor="creator-kes" className="text-xs font-medium text-[#57534E]">
                    Suggested KES amounts (comma separated)
                  </label>
                  <input
                    id="creator-kes"
                    value={form.kesAmounts}
                    onChange={(e) => setForm({ ...form, kesAmounts: e.target.value })}
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 font-mono-tabular text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="creator-usd" className="text-xs font-medium text-[#57534E]">
                    Suggested USD amounts (comma separated)
                  </label>
                  <input
                    id="creator-usd"
                    value={form.usdAmounts}
                    onChange={(e) => setForm({ ...form, usdAmounts: e.target.value })}
                    className="min-h-[44px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 font-mono-tabular text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <input
                  type="url"
                  aria-label="Telegram URL"
                  value={form.telegram}
                  onChange={(e) => setForm({ ...form, telegram: e.target.value })}
                  placeholder="https://t.me/..."
                  className="min-h-[42px] rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
                <input
                  type="url"
                  aria-label="Instagram URL"
                  value={form.instagram}
                  onChange={(e) => setForm({ ...form, instagram: e.target.value })}
                  placeholder="https://instagram.com/..."
                  className="min-h-[42px] rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
                <input
                  type="url"
                  aria-label="Website URL"
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                  placeholder="https://..."
                  className="min-h-[42px] rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-xs focus:border-[#1B4332] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Optional Per-Creator PayPal Hosted Checkout Override */}
              <details className="rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] p-3.5">
                <summary className="cursor-pointer text-xs font-semibold text-[#141413]">
                  Dedicated PayPal Hosted Button Override (Optional — for per-creator attribution)
                </summary>
                <div className="mt-3 space-y-3">
                  <p className="text-[11px] leading-relaxed text-[#57534E]">
                    Leave blank to use Gratilo’s default platform PayPal Hosted button. Assign a dedicated PayPal button ID and URL here to attribute hosted payments directly to this creator.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      aria-label="Creator Hosted Button ID"
                      value={form.hostedButtonId}
                      onChange={(e) =>
                        setForm({ ...form, hostedButtonId: e.target.value })
                      }
                      placeholder="Hosted Button ID (e.g. P4EVVCA5TXY4G)"
                      className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-white px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:outline-none"
                    />
                    <select
                      aria-label="Creator Hosted Pricing Mode"
                      value={form.hostedPricingMode}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          hostedPricingMode: e.target.value as 'fixed' | 'customer_set',
                        })
                      }
                      className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs focus:border-[#1B4332] focus:outline-none"
                    >
                      <option value="customer_set">Customer-set price on PayPal</option>
                      <option value="fixed">Fixed price on PayPal</option>
                    </select>
                  </div>
                  <input
                    type="url"
                    aria-label="Creator Hosted Payment URL"
                    value={form.hostedPaymentUrl}
                    onChange={(e) =>
                      setForm({ ...form, hostedPaymentUrl: e.target.value })
                    }
                    placeholder="https://www.paypal.com/ncp/payment/..."
                    className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-white px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:outline-none"
                  />
                  {form.hostedPricingMode === 'fixed' && (
                    <input
                      type="number"
                      step="any"
                      min="0"
                      aria-label="Creator Hosted Fixed Amount USD"
                      value={form.hostedFixedAmountMajor}
                      onChange={(e) =>
                        setForm({ ...form, hostedFixedAmountMajor: e.target.value })
                      }
                      placeholder="Optional fixed display price (USD)"
                      className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-white px-3 font-mono-tabular text-xs focus:border-[#1B4332] focus:outline-none"
                    />
                  )}
                </div>
              </details>

              <div className="flex justify-end gap-2.5 border-t border-[#ECECE6] pt-4">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="min-h-[44px] rounded-xl border border-[#E5E5E0] bg-white px-5 text-sm font-medium text-[#141413]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="min-h-[44px] rounded-xl bg-[#1B4332] px-6 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                >
                  {saving
                    ? 'Saving...'
                    : editingCreator
                      ? 'Save changes'
                      : 'Create creator'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 1–5 Photo Image Manager Modal with Preview Before Save & Delete Confirmation */}
      {imageModalCreator && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Manage photographs for ${imageModalCreator.name}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4 backdrop-blur-xs"
        >
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl sm:rounded-2xl bg-white p-5 sm:p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-[#ECECE6] pb-3">
              <div>
                <h2 className="font-display text-xl font-medium text-[#141413]">
                  {imageModalCreator.name}&apos;s Photographs
                </h2>
                <p className="font-mono-tabular text-xs text-[#57534E]">
                  {imageModalCreator.images.length} of {MAX_CREATOR_IMAGES} photographs · 1–{MAX_CREATOR_IMAGES} recommended · JPEG, PNG, WebP (max 5 MB)
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  clearPendingStage();
                  setConfirmDeleteImg(null);
                  setImageModalCreator(null);
                }}
                aria-label="Close photograph manager"
                className="flex h-10 w-10 items-center justify-center rounded-lg text-[#57534E] hover:bg-[#F4F4F2]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Hidden input for replacing an existing photo */}
            <input
              ref={replaceInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleSelectReplaceImage}
              className="hidden"
            />

            {/* Staged Image Preview Before Saving */}
            {pendingStage && (
              <div className="rounded-xl border border-[#1B4332]/35 bg-[#F8FAF8] p-4 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#1B4332]">
                      {pendingStage.mode === 'replace'
                        ? 'Preview replacement photo'
                        : 'Preview new photo before saving'}
                    </p>
                    <p className="font-mono-tabular text-[11px] text-[#57534E]">
                      {pendingStage.file.name} · {(pendingStage.file.size / 1024).toFixed(0)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={clearPendingStage}
                    className="text-xs font-medium text-[#57534E] hover:text-[#141413]"
                  >
                    Discard
                  </button>
                </div>

                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <img
                    src={pendingStage.previewUrl}
                    alt="Selected upload preview"
                    className="h-36 w-36 shrink-0 rounded-xl border border-[#E5E5E0] object-cover bg-white"
                  />
                  <div className="flex-1 space-y-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="staged-alt-text"
                        className="text-xs font-medium text-[#57534E]"
                      >
                        Photo description / alt text
                      </label>
                      <input
                        id="staged-alt-text"
                        type="text"
                        maxLength={140}
                        value={pendingStage.altText}
                        onChange={(e) =>
                          setPendingStage((prev) =>
                            prev ? { ...prev, altText: e.target.value } : null
                          )
                        }
                        className="min-h-[40px] w-full rounded-lg border border-[#E5E5E0] bg-white px-3 text-xs focus:border-[#1B4332] focus:outline-none"
                      />
                    </div>

                    {pendingStage.mode === 'add' && (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#141413]">
                        <input
                          type="checkbox"
                          checked={pendingStage.makePrimary}
                          onChange={(e) =>
                            setPendingStage((prev) =>
                              prev ? { ...prev, makePrimary: e.target.checked } : null
                            )
                          }
                          className="h-4 w-4 rounded accent-[#1B4332]"
                        />
                        Use as primary profile photograph
                      </label>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => void handleSaveStagedImage()}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {uploadingImage
                          ? 'Saving...'
                          : pendingStage.mode === 'replace'
                            ? 'Save replacement'
                            : 'Save photo'}
                      </button>
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={clearPendingStage}
                        className="min-h-[40px] rounded-lg border border-[#E5E5E0] bg-white px-4 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Permanent Delete Confirmation */}
            {confirmDeleteImg && (
              <div
                role="alertdialog"
                aria-label="Confirm image deletion"
                className="rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2] p-4 space-y-3"
              >
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B91C1C]" />
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#991B1B]">
                      Permanently delete &ldquo;{confirmDeleteImg.altText || 'this photograph'}&rdquo;?
                    </p>
                    <p className="text-xs text-[#7F1D1D]">
                      {imageModalCreator.images.length === 1
                        ? 'This is the last remaining photo on this profile. You can delete it now and upload a new primary photo right away, or use Replace instead.'
                        : confirmDeleteImg.isPrimary
                          ? 'This is currently the primary profile photo. The next photo in the gallery will automatically become the primary photo.'
                          : 'This removes the image from the creator gallery and storage immediately.'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={deletingImage}
                    onClick={() => void handleConfirmDeleteImage()}
                    className="min-h-[38px] rounded-lg bg-[#B91C1C] px-4 text-xs font-semibold text-white hover:bg-[#991B1B] disabled:opacity-55"
                  >
                    {deletingImage ? 'Deleting...' : 'Yes, permanently delete'}
                  </button>
                  <button
                    type="button"
                    disabled={deletingImage}
                    onClick={() => setConfirmDeleteImg(null)}
                    className="min-h-[38px] rounded-lg border border-[#E5E5E0] bg-white px-4 text-xs font-medium text-[#141413]"
                  >
                    Keep photo
                  </button>
                </div>
              </div>
            )}

            {/* Add additional photo trigger */}
            {!pendingStage &&
              (imageModalCreator.images.length < MAX_CREATOR_IMAGES ? (
                <div className="flex flex-col gap-3 rounded-xl border border-dashed border-[#C6C4BC] bg-[#FAFAF9] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-xs font-medium text-[#141413]">
                      Add photograph ({imageModalCreator.images.length}/{MAX_CREATOR_IMAGES})
                    </p>
                    <p className="text-[11px] text-[#57534E]">
                      Select an image to preview before saving. Drag rows or use arrows below to reorder.
                    </p>
                  </div>
                  <label className="inline-flex min-h-[42px] cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] whitespace-nowrap shrink-0">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Choose Photo</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={uploadingImage}
                      onChange={handleSelectAddImage}
                      className="hidden"
                    />
                  </label>
                </div>
              ) : (
                <p className="rounded-xl bg-[#FAFAF9] px-4 py-3 text-xs text-[#57534E]">
                  Maximum limit of {MAX_CREATOR_IMAGES} photographs reached for {imageModalCreator.name}. Replace or delete any photo below to update the gallery.
                </p>
              ))}

            {/* Existing photos list with drag-and-drop & controls */}
            <div className="space-y-2.5">
              {imageModalCreator.images.length === 0 ? (
                <p className="rounded-xl border border-[#F0EFEA] bg-[#FAFAF9] py-8 text-center text-sm text-[#57534E]">
                  No photographs on this profile yet. Upload at least 1 primary profile photo so visitors see {imageModalCreator.name}&apos;s portrait.
                </p>
              ) : (
                imageModalCreator.images.map((img, idx) => (
                  <div
                    key={img.id}
                    draggable
                    onDragStart={() => setDraggedIdx(idx)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedIdx !== null && draggedIdx !== idx) {
                        void handleMoveImage(draggedIdx, idx);
                      }
                      setDraggedIdx(null);
                    }}
                    onDragEnd={() => setDraggedIdx(null)}
                    className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-colors ${
                      draggedIdx === idx
                        ? 'border-[#1B4332] bg-[#F8FAF8]'
                        : 'border-[#E5E5E0] bg-white'
                    }`}
                  >
                    <span
                      title="Drag to reorder"
                      className="cursor-grab text-[#A8A29E] active:cursor-grabbing"
                    >
                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <ResilientImage
                      src={img.url}
                      alt={img.altText || imageModalCreator.name}
                      className="h-16 w-16 shrink-0 rounded-lg border border-[#E5E5E0]"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-medium text-[#141413] truncate">
                        {img.altText || `Photograph ${idx + 1}`}
                      </p>
                      <p className="text-[11px] text-[#57534E]">
                        {img.isPrimary ? (
                          <span className="font-semibold text-[#1B4332]">
                            Primary profile photo &amp; link preview
                          </span>
                        ) : (
                          `Gallery position #${idx + 1}`
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {!img.isPrimary && (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.setPrimaryImage(imageModalCreator.id, img.id);
                            setNotice('Primary profile photograph updated.');
                            await loadCreators();
                          }}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                        >
                          <Star className="h-3 w-3" />
                          Set primary
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleMoveImage(idx, idx - 1)}
                        disabled={idx === 0}
                        aria-label="Move photo up"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E5E0] disabled:opacity-35"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleMoveImage(idx, idx + 1)}
                        disabled={idx === imageModalCreator.images.length - 1}
                        aria-label="Move photo down"
                        className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E5E5E0] disabled:opacity-35"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplacingImageId(img.id);
                          replaceInputRef.current?.click();
                        }}
                        className="min-h-[34px] rounded-lg border border-[#E5E5E0] px-2.5 text-xs font-medium text-[#57534E] hover:bg-[#F4F4F2]"
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete photograph ${idx + 1}`}
                        onClick={() =>
                          setConfirmDeleteImg({
                            id: img.id,
                            altText: img.altText,
                            isPrimary: img.isPrimary,
                          })
                        }
                        className="flex h-8 w-8 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
