import type { Request, Response, NextFunction } from 'express';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import {
  profiles,
  roles,
  adminUsers,
  staffUsers,
  auditLogs,
} from '../db/schema.ts';
import {
  type AuthActor,
  type PermissionAction,
  OWNER_PERMISSIONS,
  canPerformAction,
  getConfiguredOwnerEmails,
} from '../server/rbac.ts';

export interface AuthRequest extends Request {
  actor?: AuthActor;
}

async function resolveActorFromToken(
  uid: string,
  email: string,
  displayName: string,
  avatarUrl?: string
): Promise<AuthActor | null> {
  const normalizedEmail = email.trim().toLowerCase();

  // Upsert profile safely on concurrent requests
  const [profile] = await db
    .insert(profiles)
    .values({
      uid,
      email: normalizedEmail,
      displayName: displayName || normalizedEmail.split('@')[0] || 'User',
      avatarUrl: avatarUrl || null,
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: profiles.uid,
      set: {
        email: normalizedEmail,
        displayName: displayName || normalizedEmail.split('@')[0] || 'User',
        avatarUrl: avatarUrl || null,
        updatedAt: new Date(),
      },
    })
    .returning();

  // Ensure owner/staff roles exist
  let [ownerRole] = await db.select().from(roles).where(eq(roles.code, 'owner'));
  if (!ownerRole) {
    [ownerRole] = await db
      .insert(roles)
      .values({
        code: 'owner',
        name: 'Owner / Super Admin',
        description: 'Full administrative control over Gratilo.',
      })
      .onConflictDoNothing()
      .returning();
    if (!ownerRole) {
      [ownerRole] = await db.select().from(roles).where(eq(roles.code, 'owner'));
    }
  }

  // Check if user is an existing active admin_user
  const [existingAdmin] = await db
    .select()
    .from(adminUsers)
    .where(eq(adminUsers.profileId, profile.id));

  if (existingAdmin && existingAdmin.isActive) {
    return {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      role: 'owner',
      permissions: OWNER_PERMISSIONS,
    };
  }

  // Auto-bootstrap configured owner email as primary OWNER / SUPER ADMIN
  const ownerEmails = getConfiguredOwnerEmails();
  if (ownerEmails.includes(normalizedEmail) && ownerRole) {
    await db
      .insert(adminUsers)
      .values({
        profileId: profile.id,
        roleId: ownerRole.id,
        isPrimaryOwner: true,
        isActive: true,
      })
      .onConflictDoNothing();

    return {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      role: 'owner',
      permissions: OWNER_PERMISSIONS,
    };
  }

  // Otherwise check if user is an authorized active staff member
  const [staffRow] = await db
    .select()
    .from(staffUsers)
    .where(eq(staffUsers.email, normalizedEmail));

  if (staffRow && staffRow.isActive) {
    if (!staffRow.profileId) {
      await db
        .update(staffUsers)
        .set({
          profileId: profile.id,
          displayName: staffRow.displayName || profile.displayName,
          updatedAt: new Date(),
        })
        .where(eq(staffUsers.id, staffRow.id));
    }

    return {
      uid: profile.uid,
      email: profile.email,
      displayName: staffRow.displayName || profile.displayName,
      role: 'staff',
      permissions: staffRow.permissionsJson,
    };
  }

  return null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Missing authentication token.' });
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email) {
      return res.status(403).json({ error: 'Account email is required for admin access.' });
    }

    const actor = await resolveActorFromToken(
      decoded.uid,
      decoded.email,
      decoded.name || '',
      decoded.picture
    );

    if (!actor) {
      return res.status(403).json({
        error:
          'Your account is not authorized to access Gratilo Admin. Ask the platform owner to add you as authorized staff.',
      });
    }

    req.actor = actor;
    return next();
  } catch (err) {
    console.error('Firebase token verification error:', err);
    return res.status(401).json({ error: 'Invalid or expired authentication session.' });
  }
};

export function requirePermission(action: PermissionAction) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.actor) {
      return res.status(401).json({ error: 'Authentication required.' });
    }
    if (!canPerformAction(req.actor, action)) {
      return res.status(403).json({
        error: 'You do not have permission to perform this action.',
      });
    }
    return next();
  };
}

export async function recordAuditLog(params: {
  actor: AuthActor;
  action: string;
  targetType: string;
  targetId?: string | number;
  details?: Record<string, unknown>;
  ipAddress?: string;
}): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      actorRole: params.actor.role,
      action: params.action,
      targetType: params.targetType,
      targetId: params.targetId !== undefined ? String(params.targetId) : '',
      detailsJson: params.details || {},
      ipAddress: params.ipAddress || '',
    });
  } catch (err) {
    console.error('Audit log insert failed:', err);
  }
}
