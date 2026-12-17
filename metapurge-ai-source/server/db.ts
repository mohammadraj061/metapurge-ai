import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { PlanId, UserRecord } from './types.ts';
import { normalizePlanId } from './plans.ts';

const WORKSPACE_ROOT = process.cwd();
export const DATA_DIR = path.join(WORKSPACE_ROOT, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const CLEANED_DIR = path.join(DATA_DIR, 'cleaned');

export const SUPER_ADMIN_ID = 'usr_super_admin_01';

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(CLEANED_DIR, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'metapurge.db'));

db.exec(`
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user',
    plan TEXT NOT NULL DEFAULT 'free',
    billing_cycle TEXT NOT NULL DEFAULT 'monthly',
    subscription_status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    plan TEXT NOT NULL,
    billing_cycle TEXT NOT NULL,
    amount_usd REAL NOT NULL,
    status TEXT NOT NULL,
    card_last4 TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS jobs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    original_name TEXT NOT NULL,
    source_type TEXT NOT NULL,
    source_url TEXT,
    kind TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT,
    input_path TEXT NOT NULL,
    output_path TEXT,
    output_name TEXT,
    before_report TEXT NOT NULL,
    after_report TEXT,
    cleaning_options TEXT,
    created_at TEXT NOT NULL,
    cleaned_at TEXT,
    expires_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS usage_logs (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    action TEXT NOT NULL,
    markers_removed INTEGER NOT NULL DEFAULT 0,
    bytes_processed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS saas_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  DROP TABLE IF EXISTS api_keys;
`);

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, key] = stored.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
}

function seedAndMigrateData(): void {
  // Normalize plans & enforce SINGLE Super Admin invariant
  db.exec(`
    UPDATE users SET plan = 'pro' WHERE plan NOT IN ('free', 'pro');
    UPDATE users SET role = 'superadmin' WHERE id IN ('usr_admin_owner', '${SUPER_ADMIN_ID}') OR email = 'admin@metapurge.ai';
    UPDATE users SET role = 'user' WHERE role != 'superadmin' OR (email != 'admin@metapurge.ai' AND id NOT IN ('usr_admin_owner', '${SUPER_ADMIN_ID}'));
    UPDATE invoices SET plan = 'pro', amount_usd = CASE WHEN billing_cycle = 'yearly' THEN 59.99 ELSE 7.99 END
      WHERE plan NOT IN ('free', 'pro') OR amount_usd NOT IN (0, 7.99, 59.99);
  `);

  const superAdminExists = db
    .prepare(`SELECT id FROM users WHERE role = 'superadmin' LIMIT 1`)
    .get() as { id: string } | undefined;

  if (!superAdminExists) {
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, role, plan, billing_cycle, subscription_status, created_at)
       VALUES (?, ?, ?, ?, 'superadmin', 'pro', 'yearly', 'active', ?)`
    ).run(
      SUPER_ADMIN_ID,
      'admin@metapurge.ai',
      'Super Admin',
      hashPassword('admin123'),
      now
    );

    const demoUsers: Array<{
      id: string;
      email: string;
      name: string;
      plan: PlanId;
      cycle: 'monthly' | 'yearly';
      amount: number;
    }> = [
      { id: 'usr_creator_1', email: 'rafiq.creator@studio.io', name: 'Rafiq Ahmed', plan: 'pro', cycle: 'yearly', amount: 59.99 },
      { id: 'usr_agency_1', email: 'sarah@viralscale.co', name: 'Sarah Lin', plan: 'pro', cycle: 'yearly', amount: 59.99 },
      { id: 'usr_pro_2', email: 'tanvir.media@gmail.com', name: 'Tanvir Hasan', plan: 'pro', cycle: 'monthly', amount: 7.99 },
      { id: 'usr_free_1', email: 'nusrat.design@gmail.com', name: 'Nusrat Jahan', plan: 'free', cycle: 'monthly', amount: 0 },
    ];

    for (const u of demoUsers) {
      db.prepare(
        `INSERT OR IGNORE INTO users (id, email, name, password_hash, role, plan, billing_cycle, subscription_status, created_at)
         VALUES (?, ?, ?, ?, 'user', ?, ?, 'active', ?)`
      ).run(u.id, u.email, u.name, hashPassword('demo1234'), u.plan, u.cycle, now);

      if (u.amount > 0) {
        db.prepare(
          `INSERT INTO invoices (id, user_id, plan, billing_cycle, amount_usd, status, card_last4, created_at)
           VALUES (?, ?, ?, ?, ?, 'paid', '4242', ?)`
        ).run(`inv_${crypto.randomBytes(6).toString('hex')}`, u.id, u.plan, u.cycle, u.amount, now);
      }
    }

    const seedUsage = [
      { owner: 'usr_creator_1', kind: 'image', markers: 6, bytes: 4_200_000 },
      { owner: 'usr_creator_1', kind: 'video', markers: 4, bytes: 28_500_000 },
      { owner: 'usr_agency_1', kind: 'image', markers: 9, bytes: 8_900_000 },
      { owner: 'usr_agency_1', kind: 'video', markers: 5, bytes: 62_000_000 },
    ];
    for (const item of seedUsage) {
      db.prepare(
        `INSERT INTO usage_logs (id, owner_id, kind, action, markers_removed, bytes_processed, created_at)
         VALUES (?, ?, ?, 'clean', ?, ?, ?)`
      ).run(
        `ulg_${crypto.randomBytes(5).toString('hex')}`,
        item.owner,
        item.kind,
        item.markers,
        item.bytes,
        now
      );
    }

    const defaultSettings: Record<string, string> = {
      brandName: 'MetaPurge AI',
      stripeMode: 'test',
      stripePublishableKey: 'pk_test_51MetaPurgeReadyForLiveDeployment',
      autoDeleteMinutes: '30',
      guestFreeEnabled: 'true',
      sslCommerzReady: 'true',
    };
    for (const [k, v] of Object.entries(defaultSettings)) {
      db.prepare('INSERT OR IGNORE INTO saas_settings (key, value) VALUES (?, ?)').run(k, v);
    }
  }
}

seedAndMigrateData();

export function rowToUser(row: Record<string, unknown>): UserRecord {
  const rawStatus = String(row.subscription_status || 'active');
  const subscriptionStatus: UserRecord['subscriptionStatus'] =
    rawStatus === 'paused' ? 'paused' : rawStatus === 'canceled' ? 'canceled' : 'active';

  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    role: row.role === 'superadmin' ? 'superadmin' : 'user',
    plan: normalizePlanId(row.plan),
    billingCycle: row.billing_cycle === 'yearly' ? 'yearly' : 'monthly',
    subscriptionStatus,
    createdAt: String(row.created_at),
  };
}
