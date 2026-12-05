import React, { useCallback, useEffect, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import type { StaffMemberDTO, StaffPermissions } from '../../types/index.ts';

interface AdminStaffTabProps {
  api: ReturnType<typeof import('../../services/api.ts').createAdminApi>;
}

const DEFAULT_PERMS: StaffPermissions = {
  canCreateCreators: true,
  canEditCreators: true,
  canManageImages: true,
  canViewTransactions: false,
  canManageCategories: false,
};

const PERMISSION_LABELS: Array<{ key: keyof StaffPermissions; label: string }> = [
  { key: 'canCreateCreators', label: 'Create creator profiles' },
  { key: 'canEditCreators', label: 'Edit profiles & descriptions' },
  { key: 'canManageImages', label: 'Upload & manage creator images' },
  { key: 'canManageCategories', label: 'Edit appreciation categories' },
  { key: 'canViewTransactions', label: 'View attributed transactions (read-only)' },
];

export function AdminStaffTab({ api }: AdminStaffTabProps) {
  const [staff, setStaff] = useState<StaffMemberDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [permissions, setPermissions] = useState<StaffPermissions>(DEFAULT_PERMS);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getStaff();
      setStaff(res.staff);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAuthorize = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.saveStaff({
        email: email.trim().toLowerCase(),
        displayName: displayName.trim(),
        permissions,
      });
      setEmail('');
      setDisplayName('');
      setPermissions(DEFAULT_PERMS);
      setNotice('Authorized staff account saved. They can now sign in with Google.');
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStaffPermission = async (
    member: StaffMemberDTO,
    key: keyof StaffPermissions
  ) => {
    const next = {
      ...member.permissionsJson,
      [key]: !member.permissionsJson[key],
    };
    try {
      await api.updateStaff(member.id, { permissions: next });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-medium text-[#141413]">
          Staff &amp; Permissions
        </h1>
        <p className="text-xs text-[#57534E]">
          Delegate creator profile management to trusted team members. Staff are strictly blocked from payment secrets, settlement configuration, audit logs, and financial record deletion.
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
        onSubmit={handleAuthorize}
        className="rounded-xl border border-[#E5E5E0] bg-white p-5 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[#141413]">
          Authorize Staff Member
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <input
            type="text"
            required
            aria-label="Staff name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Staff member full name"
            className="min-h-[42px] rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
          />
          <input
            type="email"
            required
            aria-label="Staff Google email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Google account email (e.g. manager@domain.com)"
            className="min-h-[42px] rounded-xl border border-[#E5E5E0] bg-[#FAFAF9] px-3.5 text-sm focus:border-[#1B4332] focus:bg-white focus:outline-none"
          />
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {PERMISSION_LABELS.map((item) => (
            <label
              key={item.key}
              className="flex min-h-[38px] cursor-pointer items-center gap-2 text-xs text-[#141413]"
            >
              <input
                type="checkbox"
                checked={permissions[item.key]}
                onChange={(e) =>
                  setPermissions((prev) => ({
                    ...prev,
                    [item.key]: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded accent-[#1B4332]"
              />
              {item.label}
            </label>
          ))}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#1B4332] px-5 text-xs font-semibold text-white hover:bg-[#143326] disabled:opacity-55"
        >
          <UserPlus className="h-4 w-4" />
          {saving ? 'Authorizing...' : 'Authorize Staff Account'}
        </button>
      </form>

      <div className="divide-y divide-[#F0EFEA] rounded-xl border border-[#E5E5E0] bg-white">
        {loading ? (
          <p className="p-6 text-sm text-[#57534E]">Loading staff directory...</p>
        ) : staff.length === 0 ? (
          <p className="p-6 text-sm text-[#57534E]">
            No staff members authorized yet. Only the Owner / Super Admin currently has access.
          </p>
        ) : (
          staff.map((member) => (
            <div key={member.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-medium text-[#141413]">{member.displayName}</p>
                  <p className="font-mono-tabular text-xs text-[#57534E]">
                    {member.email} ·{' '}
                    <span className={member.isActive ? 'text-[#166534]' : 'text-[#B91C1C]'}>
                      {member.isActive ? 'Active' : 'Suspended'}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      await api.updateStaff(member.id, { isActive: !member.isActive });
                      await load();
                    }}
                    className="min-h-[34px] rounded-lg border border-[#E5E5E0] px-3 text-xs font-medium text-[#141413] hover:bg-[#F4F4F2]"
                  >
                    {member.isActive ? 'Suspend' : 'Reactivate'}
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${member.email}`}
                    onClick={async () => {
                      await api.deleteStaff(member.id);
                      await load();
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                {PERMISSION_LABELS.map((item) => (
                  <label
                    key={item.key}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#57534E]"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(member.permissionsJson[item.key])}
                      onChange={() => void toggleStaffPermission(member, item.key)}
                      className="h-3.5 w-3.5 rounded accent-[#1B4332]"
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
