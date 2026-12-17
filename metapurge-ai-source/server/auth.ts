import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db, rowToUser } from './db.ts';
import { PLANS } from './plans.ts';
import type { PlanDefinition, UserRecord } from './types.ts';

export interface AuthContext {
  ownerId: string;
  user: UserRecord | null;
  plan: PlanDefinition;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function createSession(userId: string): string {
  const token = `mps_${crypto.randomBytes(28).toString('hex')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(token, userId, now.toISOString(), expires.toISOString());
  return token;
}

export function resolveAuth(req: Request): AuthContext {
  const authHeader = req.headers.authorization || '';
  const guestHeader = String(req.headers['x-guest-id'] || '').trim();

  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const sessionRow = db
      .prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?')
      .get(token) as { user_id: string; expires_at: string } | undefined;

    if (sessionRow && new Date(sessionRow.expires_at).getTime() > Date.now()) {
      const userRow = db
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(sessionRow.user_id) as Record<string, unknown> | undefined;
      if (userRow) {
        const user = rowToUser(userRow);
        // Single Super Admin ALWAYS has lifetime free unlimited access to every feature
        if (user.role === 'superadmin') {
          return {
            ownerId: user.id,
            user,
            plan: PLANS.pro,
          };
        }
        const effectivePlan =
          user.subscriptionStatus === 'active'
            ? PLANS[user.plan] || PLANS.free
            : PLANS.free;
        return {
          ownerId: user.id,
          user,
          plan: effectivePlan,
        };
      }
    }
  }

  const sanitizedGuest =
    guestHeader && /^[a-zA-Z0-9_-]{8,64}$/.test(guestHeader)
      ? `guest_${guestHeader}`
      : `guest_default`;

  return {
    ownerId: sanitizedGuest,
    user: null,
    plan: PLANS.free,
  };
}

export function attachAuth(req: Request, _res: Response, next: NextFunction): void {
  req.auth = resolveAuth(req);
  next();
}

export function requireUser(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth?.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.auth?.user || req.auth.user.role !== 'superadmin') {
    res.status(403).json({ error: 'Super Admin access only.' });
    return;
  }
  next();
}

export function getUsageSummary(
  ownerId: string,
  plan: PlanDefinition,
  isSignedIn = !ownerId.startsWith('guest_'),
  isSuperAdmin = false
): {
  usedToday: number;
  usedThisMonth: number;
  imagesCleanedToday: number;
  dailyLimit: number;
  monthlyLimit: number;
  remainingToday: number;
  remainingMonth: number;
  unlimited: boolean;
  imageUnlimited: boolean;
  lifetimeFree: boolean;
} {
  const now = new Date();
  const dayStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  ).toISOString();
  const monthStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
  ).toISOString();

  // Image cleaning is 100% FREE & UNLIMITED for all users.
  // Free-tier daily quotas only count video cleans.
  const videoDayRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM usage_logs WHERE owner_id = ? AND kind = 'video' AND action = 'clean' AND created_at >= ?`
    )
    .get(ownerId, dayStart) as { cnt: number };

  const videoMonthRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM usage_logs WHERE owner_id = ? AND kind = 'video' AND action = 'clean' AND created_at >= ?`
    )
    .get(ownerId, monthStart) as { cnt: number };

  const imageDayRow = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM usage_logs WHERE owner_id = ? AND kind = 'image' AND action = 'clean' AND created_at >= ?`
    )
    .get(ownerId, dayStart) as { cnt: number };

  const usedToday = Number(videoDayRow?.cnt || 0);
  const usedThisMonth = Number(videoMonthRow?.cnt || 0);
  const imagesCleanedToday = Number(imageDayRow?.cnt || 0);

  if (isSuperAdmin || plan.unlimited) {
    return {
      usedToday,
      usedThisMonth,
      imagesCleanedToday,
      dailyLimit: 999999,
      monthlyLimit: 999999,
      remainingToday: 999999,
      remainingMonth: 999999,
      unlimited: true,
      imageUnlimited: true,
      lifetimeFree: isSuperAdmin,
    };
  }

  const effectiveDailyLimit = isSignedIn ? plan.signedInDailyLimit : plan.guestDailyLimit;
  const effectiveMonthlyLimit = effectiveDailyLimit * 30;

  return {
    usedToday,
    usedThisMonth,
    imagesCleanedToday,
    dailyLimit: effectiveDailyLimit,
    monthlyLimit: effectiveMonthlyLimit,
    remainingToday: Math.max(0, effectiveDailyLimit - usedToday),
    remainingMonth: Math.max(0, effectiveMonthlyLimit - usedThisMonth),
    unlimited: false,
    imageUnlimited: true,
    lifetimeFree: false,
  };
}
