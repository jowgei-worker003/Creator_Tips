import React, { useCallback, useEffect, useState } from 'react';
import type { AuditLogDTO, BrandConfig } from '../../types/index.ts';

interface TabApiProps {
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
}

export function AdminAuditTab({ api }: TabApiProps) {
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAuditLogs()
      .then((res) => setLogs(res.logs))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [api]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium text-[#141413]">
          Audit Logs
        </h1>
        <p className="text-xs text-[#57534E]">
          Immutable record of administrative and staff actions across Gratilo.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-[#E5E5E0] bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#ECECE6] bg-[#FAFAF9] font-medium text-[#57534E]">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Target</th>
                <th className="px-4 py-3">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0EFEA]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#57534E]">
                    Loading audit log...
                  </td>
                </tr>
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[#57534E]">
                    No administrative actions logged yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAFAF9]">
                    <td className="whitespace-nowrap px-4 py-3 font-mono-tabular text-[#57534E]">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#141413]">{log.actorEmail}</p>
                      <p className="capitalize text-[#78716C]">{log.actorRole}</p>
                    </td>
                    <td className="px-4 py-3 font-mono-tabular font-medium text-[#1B4332]">
                      {log.action}
                    </td>
                    <td className="px-4 py-3 text-[#57534E]">
                      {log.targetType}
                      {log.targetId ? ` #${log.targetId}` : ''}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 font-mono-tabular text-[11px] text-[#78716C]">
                      {JSON.stringify(log.detailsJson)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function AdminSettingsTab({ api }: TabApiProps) {
  const [brand, setBrand] = useState<BrandConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.getBrandSettings();
      setBrand(res.brand);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brand) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.updateBrandSettings(brand);
      setBrand(res.brand);
      setNotice('Centralized brand configuration updated.');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (!brand) {
    return <p className="text-sm text-[#57534E]">Loading brand configuration...</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium text-[#141413]">
          Brand Configuration
        </h1>
        <p className="text-xs text-[#57534E]">
          Centralized brand identity — update platform name, domain, contact email, accent color, and default currency without modifying code.
        </p>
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

      <form
        onSubmit={handleSave}
        className="max-w-2xl rounded-xl border border-[#E5E5E0] bg-white p-6 space-y-4"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="brand-site-name" className="text-xs font-medium text-[#57534E]">
              Site name
            </label>
            <input
              id="brand-site-name"
              required
              value={brand.siteName}
              onChange={(e) => setBrand({ ...brand, siteName: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="brand-domain" className="text-xs font-medium text-[#57534E]">
              Primary domain
            </label>
            <input
              id="brand-domain"
              required
              value={brand.domain}
              onChange={(e) => setBrand({ ...brand, domain: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 font-mono-tabular text-sm"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="brand-tagline" className="text-xs font-medium text-[#57534E]">
            Platform tagline
          </label>
          <input
            id="brand-tagline"
            required
            value={brand.tagline}
            onChange={(e) => setBrand({ ...brand, tagline: e.target.value })}
            className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="brand-email" className="text-xs font-medium text-[#57534E]">
              Contact email
            </label>
            <input
              id="brand-email"
              type="email"
              required
              value={brand.contactEmail}
              onChange={(e) => setBrand({ ...brand, contactEmail: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="brand-currency" className="text-xs font-medium text-[#57534E]">
              Default currency
            </label>
            <select
              id="brand-currency"
              value={brand.defaultCurrency}
              onChange={(e) => setBrand({ ...brand, defaultCurrency: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3 font-mono-tabular text-sm"
            >
              <option value="KES">KES</option>
              <option value="USD">USD</option>
              <option value="GBP">GBP</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="brand-color" className="text-xs font-medium text-[#57534E]">
              Accent hex color
            </label>
            <input
              id="brand-color"
              value={brand.primaryColor}
              onChange={(e) => setBrand({ ...brand, primaryColor: e.target.value })}
              className="min-h-[42px] w-full rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 font-mono-tabular text-sm"
            />
          </div>
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-xl bg-[#1B4332] px-6 text-sm font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
          >
            {saving ? 'Saving...' : 'Save Brand Configuration'}
          </button>
        </div>
      </form>
    </div>
  );
}
