import type { StaffPermissions } from '../db/schema.ts';

export type AdminRole = 'owner' | 'staff';

export type PermissionAction =
  | 'view_dashboard'
  | 'create_creator'
  | 'edit_creator'
  | 'delete_creator'
  | 'manage_images'
  | 'view_transactions'
  | 'export_transactions'
  | 'flag_transaction'
  | 'add_transaction_note'
  | 'view_supporters'
  | 'manage_supporters'
  | 'export_reports'
  | 'manage_categories'
  | 'manage_staff'
  | 'manage_payments'
  | 'view_audit_logs'
  | 'manage_brand_settings';

export interface AuthActor {
  uid: string;
  email: string;
  displayName: string;
  role: AdminRole;
  permissions: StaffPermissions;
}

export const OWNER_PERMISSIONS: StaffPermissions = {
  canCreateCreators: true,
  canEditCreators: true,
  canManageImages: true,
  canViewTransactions: true,
  canManageCategories: true,
};

export const DEFAULT_STAFF_PERMISSIONS: StaffPermissions = {
  canCreateCreators: true,
  canEditCreators: true,
  canManageImages: true,
  canViewTransactions: false,
  canManageCategories: false,
};

/**
 * Pure server-side authorization evaluator.
 * OWNER / SUPER ADMIN has full access.
 * STAFF / CREATOR MANAGER is strictly restricted to delegated permissions and
 * can NEVER access payment credentials/settings, supporter records, financial
 * investigations, staff accounts, audit logs, brand settings, or financial deletion.
 */
export function canPerformAction(
  actor: Pick<AuthActor, 'role' | 'permissions'> | null | undefined,
  action: PermissionAction
): boolean {
  if (!actor) return false;
  if (actor.role === 'owner') return true;

  switch (action) {
    case 'view_dashboard':
      return true;
    case 'create_creator':
      return Boolean(actor.permissions.canCreateCreators);
    case 'edit_creator':
      return Boolean(actor.permissions.canEditCreators);
    case 'manage_images':
      return Boolean(actor.permissions.canManageImages);
    case 'view_transactions':
    case 'export_transactions':
      return Boolean(actor.permissions.canViewTransactions);
    case 'manage_categories':
      return Boolean(actor.permissions.canManageCategories);
    // Explicitly owner-only sensitive capabilities
    case 'delete_creator':
    case 'flag_transaction':
    case 'add_transaction_note':
    case 'view_supporters':
    case 'manage_supporters':
    case 'export_reports':
    case 'manage_staff':
    case 'manage_payments':
    case 'view_audit_logs':
    case 'manage_brand_settings':
      return false;
    default:
      return false;
  }
}

export function getConfiguredOwnerEmails(): string[] {
  const configured = (process.env.OWNER_EMAIL || 'gmuraguri75@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : ['gmuraguri75@gmail.com'];
}
