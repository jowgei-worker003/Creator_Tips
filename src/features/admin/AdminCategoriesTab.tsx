import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { AppreciationCategoryDTO, AuthActorDTO } from '../../types/index.ts';
import { formatMajorAmount } from '../../utils/currency.ts';

interface AdminCategoriesTabProps {
  actor: AuthActorDTO;
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
}

export function AdminCategoriesTab({ actor, api }: AdminCategoriesTabProps) {
  const [categories, setCategories] = useState<AppreciationCategoryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [suggestedAmountMajor, setSuggestedAmountMajor] = useState('1000');
  const [iconKey, setIconKey] = useState('heart');

  const canManage = actor.role === 'owner' || actor.permissions.canManageCategories;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getCategories();
      setCategories(res.categories);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      await api.createCategory({
        name: name.trim(),
        description: description.trim(),
        iconKey,
        suggestedAmountMajor: Math.max(1, Number(suggestedAmountMajor) || 500),
        defaultCurrency: 'KES',
        displayOrder: categories.length + 1,
        isActive: true,
      });
      setName('');
      setDescription('');
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium text-[#141413]">
          Appreciation Categories
        </h1>
        <p className="text-xs text-[#57534E]">
          Configure warm, natural gestures visitors can choose when appreciating creators.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
          {error}
        </div>
      )}

      {canManage && (
        <form
          onSubmit={handleAdd}
          className="grid gap-3 rounded-xl border border-[#E5E5E0] bg-white p-4 sm:grid-cols-12"
        >
          <input
            required
            aria-label="Category name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Surprise me, Send a smile..."
            className="min-h-[42px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-sm sm:col-span-4"
          />
          <input
            aria-label="Short description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short subtitle (optional)"
            className="min-h-[42px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 text-sm sm:col-span-3"
          />
          <input
            type="number"
            min={1}
            aria-label="Suggested amount KES"
            value={suggestedAmountMajor}
            onChange={(e) => setSuggestedAmountMajor(e.target.value)}
            placeholder="KES amount"
            className="min-h-[42px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-sm sm:col-span-2"
          />
          <select
            aria-label="Icon style"
            value={iconKey}
            onChange={(e) => setIconKey(e.target.value)}
            className="min-h-[42px] rounded-lg border border-[#E5E5E0] bg-[#FAFAF9] px-2 text-xs sm:col-span-1"
          >
            <option value="heart">Heart</option>
            <option value="coffee">Coffee</option>
            <option value="gift">Gift</option>
            <option value="sun">Sun</option>
            <option value="sparkles">Special</option>
          </select>
          <button
            type="submit"
            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#1B4332] px-4 text-xs font-semibold text-white hover:bg-[#143326] sm:col-span-2"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>
      )}

      <div className="divide-y divide-[#F0EFEA] rounded-xl border border-[#E5E5E0] bg-white">
        {loading ? (
          <p className="p-6 text-sm text-[#57534E]">Loading categories...</p>
        ) : (
          categories.map((cat) => (
            <div
              key={cat.id}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
            >
              <div>
                <p className="font-medium text-[#141413]">
                  {cat.name}{' '}
                  <span className="ml-2 font-mono-tabular text-xs font-normal text-[#57534E]">
                    {formatMajorAmount(cat.suggestedAmountMajor, cat.defaultCurrency)}
                  </span>
                </p>
                {cat.description && (
                  <p className="text-xs text-[#57534E]">{cat.description}</p>
                )}
              </div>

              {canManage && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await api.updateCategory(cat.id, { isActive: !cat.isActive });
                      await load();
                    }}
                    className="min-h-[34px] rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    {cat.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete category ${cat.name}`}
                    onClick={async () => {
                      await api.deleteCategory(cat.id);
                      await load();
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
