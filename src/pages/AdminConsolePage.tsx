import { useMemo, useState } from 'react';
import {
  CreditCard,
  FileText,
  HeartHandshake,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  Settings,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { createAdminApi } from '../services/api.ts';
import {
  AdminOverviewTab,
  type TransactionDrilldownFilter,
} from '../features/admin/AdminOverviewTab.tsx';
import { AdminCreatorsTab } from '../features/admin/AdminCreatorsTab.tsx';
import { AdminTransactionsTab } from '../features/admin/AdminTransactionsTab.tsx';
import { AdminSupportersTab } from '../features/admin/AdminSupportersTab.tsx';
import { AdminCategoriesTab } from '../features/admin/AdminCategoriesTab.tsx';
import { AdminStaffTab } from '../features/admin/AdminStaffTab.tsx';
import { AdminPaymentsTab } from '../features/admin/AdminPaymentsTab.tsx';
import {
  AdminAuditTab,
  AdminSettingsTab,
} from '../features/admin/AdminAuditAndSettingsTabs.tsx';
import { TransactionDetailDrawer } from '../features/admin/TransactionDetailDrawer.tsx';
import { CreatorAnalyticsDrawer } from '../features/admin/CreatorAnalyticsDrawer.tsx';

type AdminTab =
  | 'overview'
  | 'creators'
  | 'transactions'
  | 'supporters'
  | 'categories'
  | 'staff'
  | 'payments'
  | 'audit'
  | 'settings';

interface AdminConsolePageProps {
  onNavigate: (path: string) => void;
}

export function AdminConsolePage({ onNavigate }: AdminConsolePageProps) {
  const { actor, firebaseUser, loading, authError, signInWithGoogle, signOut, getIdToken } =
    useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Cross-tab financial drill-down state
  const [txInitialFilter, setTxInitialFilter] =
    useState<TransactionDrilldownFilter | null>(null);
  const [selectedTxReference, setSelectedTxReference] = useState<string | null>(null);
  const [selectedCreatorAnalyticsId, setSelectedCreatorAnalyticsId] = useState<
    number | null
  >(null);
  const [txRefreshKey, setTxRefreshKey] = useState(0);

  const api = useMemo(() => createAdminApi(getIdToken), [getIdToken]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAFAF9]">
        <p className="text-sm text-[#57534E]">Verifying admin session...</p>
      </div>
    );
  }

  if (!actor) {
    return (
      <div className="flex min-h-screen flex-col bg-[#FAFAF9] text-[#141413]">
        <header className="border-b border-[#ECECE6] bg-white">
          <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4 sm:px-6">
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigate('/');
              }}
              className="font-display text-lg font-medium text-[#141413]"
            >
              Gratilo
            </a>
            <span className="text-xs text-[#57534E]">Owner &amp; Staff Access</span>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
          <div className="rounded-2xl border border-[#E5E5E0] bg-white p-7 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-[#57534E]">Gratilo Console</p>
              <h1 className="font-display text-2xl font-medium text-[#141413]">
                Sign in to manage Gratilo
              </h1>
              <p className="text-sm leading-relaxed text-[#57534E]">
                Restricted to the platform owner and authorized staff accounts. There is no public creator registration.
              </p>
            </div>

            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-[#DC2626]/25 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-[#991B1B]"
              >
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="flex min-h-[48px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#1B4332] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#143326]"
            >
              Continue with Google
            </button>

            {firebaseUser && (
              <div className="flex items-center justify-between border-t border-[#ECECE6] pt-4 text-xs text-[#57534E]">
                <span className="truncate">{firebaseUser.email}</span>
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="font-medium text-[#141413] underline"
                >
                  Switch account
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  const isOwner = actor.role === 'owner';
  const canViewTx = isOwner || actor.permissions.canViewTransactions;

  const navItems: Array<{
    id: AdminTab;
    label: string;
    icon: typeof LayoutDashboard;
    visible: boolean;
  }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, visible: true },
    { id: 'creators', label: 'Creators', icon: Users, visible: true },
    { id: 'transactions', label: 'Transactions', icon: Receipt, visible: canViewTx },
    { id: 'supporters', label: 'Supporters', icon: UserCheck, visible: isOwner },
    { id: 'categories', label: 'Categories', icon: HeartHandshake, visible: true },
    { id: 'staff', label: 'Staff & Roles', icon: Shield, visible: isOwner },
    { id: 'payments', label: 'Payments', icon: CreditCard, visible: isOwner },
    { id: 'audit', label: 'Audit Logs', icon: FileText, visible: isOwner },
    { id: 'settings', label: 'Brand Settings', icon: Settings, visible: isOwner },
  ];

  const visibleNav = navItems.filter((item) => item.visible);

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
  };

  const handleOpenTransactionsWithFilter = (filter: TransactionDrilldownFilter) => {
    if (!canViewTx) return;
    setTxInitialFilter({ ...filter });
    setActiveTab('transactions');
  };

  return (
    <div className="flex min-h-screen bg-[#FAFAF9] text-[#141413]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:w-64 lg:flex-col lg:border-r lg:border-[#ECECE6] lg:bg-white">
        <div className="flex h-16 items-center justify-between border-b border-[#ECECE6] px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
            className="font-display text-xl font-medium text-[#141413]"
          >
            Gratilo
          </a>
          <span className="text-[11px] font-medium text-[#57534E] capitalize">
            {actor.role}
          </span>
        </div>

        <nav aria-label="Admin sections" className="flex-1 space-y-1 p-4">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-[42px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#1B4332] text-white'
                    : 'text-[#57534E] hover:bg-[#F4F4F2] hover:text-[#141413]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[#ECECE6] p-4 space-y-2">
          <p className="truncate text-xs font-medium text-[#141413]">
            {actor.displayName}
          </p>
          <p className="truncate font-mono-tabular text-[11px] text-[#78716C]">
            {actor.email}
          </p>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#141413]"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[#ECECE6] bg-white px-4 lg:hidden">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open admin navigation"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-[#141413] hover:bg-[#F4F4F2]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-display text-lg font-medium text-[#141413]">
              Gratilo Admin
            </span>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            aria-label="Sign out"
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#57534E]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div
            className="no-print fixed inset-0 z-50 flex bg-black/50 lg:hidden"
            onClick={() => setMobileMenuOpen(false)}
          >
            <div
              className="flex w-72 max-w-[82vw] flex-col bg-white p-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-[#ECECE6] pb-3">
                <span className="font-display text-lg font-medium">Gratilo</span>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-[#57534E]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-3 flex-1 space-y-1">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3.5 text-sm font-medium ${
                        active
                          ? 'bg-[#1B4332] text-white'
                          : 'text-[#57534E] hover:bg-[#F4F4F2]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          </div>
        )}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {activeTab === 'overview' && (
            <AdminOverviewTab
              actor={actor}
              api={api}
              onNavigate={onNavigate}
              onJumpToCreators={() => setActiveTab('creators')}
              onOpenTransactionsWithFilter={handleOpenTransactionsWithFilter}
              onOpenTransactionDetail={(ref) => setSelectedTxReference(ref)}
              onOpenCreatorAnalytics={(id) => setSelectedCreatorAnalyticsId(id)}
            />
          )}
          {activeTab === 'creators' && (
            <AdminCreatorsTab
              actor={actor}
              api={api}
              onNavigate={onNavigate}
              onOpenCreatorAnalytics={
                canViewTx ? (id) => setSelectedCreatorAnalyticsId(id) : undefined
              }
            />
          )}
          {activeTab === 'transactions' && canViewTx && (
            <AdminTransactionsTab
              actor={actor}
              api={api}
              initialFilter={txInitialFilter}
              refreshKey={txRefreshKey}
              onSelectTransaction={(ref) => setSelectedTxReference(ref)}
              onOpenCreatorAnalytics={(id) => setSelectedCreatorAnalyticsId(id)}
            />
          )}
          {activeTab === 'supporters' && isOwner && (
            <AdminSupportersTab
              api={api}
              onSelectTransaction={(ref) => setSelectedTxReference(ref)}
            />
          )}
          {activeTab === 'categories' && (
            <AdminCategoriesTab actor={actor} api={api} />
          )}
          {activeTab === 'staff' && isOwner && <AdminStaffTab api={api} />}
          {activeTab === 'payments' && isOwner && <AdminPaymentsTab api={api} />}
          {activeTab === 'audit' && isOwner && <AdminAuditTab api={api} />}
          {activeTab === 'settings' && isOwner && <AdminSettingsTab api={api} />}
        </main>
      </div>

      {/* Global Slide-Over Drawers for Seamless Financial Drill-Down */}
      {canViewTx && (
        <CreatorAnalyticsDrawer
          creatorId={selectedCreatorAnalyticsId}
          api={api}
          onClose={() => setSelectedCreatorAnalyticsId(null)}
          onSelectTransaction={(ref) => setSelectedTxReference(ref)}
          onNavigate={onNavigate}
          canExport={isOwner}
        />
      )}

      {canViewTx && (
        <TransactionDetailDrawer
          reference={selectedTxReference}
          actor={actor}
          api={api}
          onClose={() => setSelectedTxReference(null)}
          onUpdated={() => setTxRefreshKey((k) => k + 1)}
          onOpenCreatorAnalytics={(id) => {
            setSelectedTxReference(null);
            setSelectedCreatorAnalyticsId(id);
          }}
        />
      )}
    </div>
  );
}
