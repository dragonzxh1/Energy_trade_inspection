/**
 * Query quota system
 * Free: 5 queries/month
 * Starter: 100 queries/month
 * Professional: unlimited
 * Enterprise: unlimited
 */

import { db } from './db'
import { getPeriodBounds } from './repository'
import { queryLimit } from './account'

export const UNLIMITED_QUOTA = -1

export interface QuotaStatus {
  used:       number
  limit:      number
  remaining:  number
  blocked:    boolean
  verificationRequired?: boolean
  resetDate:  string   // ISO date YYYY-MM-DD
}

/**
 * Get current quota usage for a user in the current billing period.
 * Returns null if userId is not provided (unauthenticated).
 */
export async function getQuotaStatus(
  userId: string,
  plan: string
): Promise<QuotaStatus> {
  const { start, end } = getPeriodBounds()
  const limit = queryLimit(plan)

  if (!isFinite(limit)) {
    return { used: 0, limit: UNLIMITED_QUOTA, remaining: UNLIMITED_QUOTA, blocked: false, resetDate: end }
  }

  const { rows } = await db.query<{ query_count: number }>(
    `SELECT query_count FROM user_query_usage
     WHERE user_id = $1 AND period_start = $2`,
    [userId, start]
  )

  const used = rows[0]?.query_count ?? 0
  const remaining = Math.max(0, limit - used)

  return {
    used,
    limit,
    remaining,
    blocked:   used >= limit,
    resetDate: end,
  }
}

/**
 * Consume one query from the user's quota.
 * Returns the updated QuotaStatus.
 * Unverified password accounts are blocked without consuming a query.
 */
export async function consumeQuota(
  userId: string,
  plan: string,
  entityId?: string,
  queryText?: string
): Promise<QuotaStatus> {
  // Block email/password users who have not yet verified their address
  const { rows: userRows } = await db.query<{
    password_hash: string | null
    emailVerified: Date | null
  }>(
    `SELECT password_hash, "emailVerified" FROM users WHERE id = $1`,
    [userId]
  )
  const u = userRows[0]
  if (u?.password_hash && !u?.emailVerified) {
    return { blocked:true, verificationRequired:true, used:0, limit:0, remaining:0, resetDate:getPeriodBounds().end }
  }

  const { start, end } = getPeriodBounds()
  const limit = queryLimit(plan)

  // Unlimited plans only log usage; they do not enforce a cap.
  if (!isFinite(limit)) {
    await logQuery(userId, entityId, queryText, 'full')
    return { used: 0, limit: UNLIMITED_QUOTA, remaining: UNLIMITED_QUOTA, blocked: false, resetDate: end }
  }

  // Upsert usage row; a request at or above the limit leaves the counter unchanged.
  const { rows } = await db.query<{ query_count: number }>(
    `INSERT INTO user_query_usage (user_id, period_start, period_end, query_count, quota_limit)
     VALUES ($1, $2, $3, 1, $4)
     ON CONFLICT (user_id, period_start) DO UPDATE
       SET query_count = user_query_usage.query_count + 1,
           last_query_at = NOW()
       WHERE user_query_usage.query_count < $4
     RETURNING query_count`,
    [userId, start, end, limit]
  )

  let used: number
  let blocked: boolean
  if (rows[0]) {
    used = rows[0].query_count
    blocked = false
  } else {
    // The guard kept the count unchanged: the limit was already reached.
    const { rows: current } = await db.query<{ query_count: number }>(
      `SELECT query_count FROM user_query_usage WHERE user_id = $1 AND period_start = $2`,
      [userId, start]
    )
    used = current[0]?.query_count ?? limit
    blocked = true
  }
  // Update last_active_at on the users table (non-blocking — failure does not affect quota)
  await db.query(
    'UPDATE users SET last_active_at = NOW() WHERE id = $1',
    [userId]
  ).catch(() => {})
  const remaining = Math.max(0, limit - used)

  await logQuery(userId, entityId, queryText, blocked ? 'blocked' : 'full')

  return { used, limit, remaining, blocked, resetDate: end }
}

/** True for an email/password account whose address has not been verified yet. */
export async function verificationRequired(userId: string): Promise<boolean> {
  const { rows } = await db.query<{ password_hash: string | null; emailVerified: Date | null }>(
    `SELECT password_hash, "emailVerified" FROM users WHERE id = $1`,
    [userId]
  )
  return Boolean(rows[0]?.password_hash && !rows[0]?.emailVerified)
}

async function logQuery(
  userId: string,
  entityId?: string,
  queryText?: string,
  resultType: 'full' | 'limited' | 'blocked' = 'full'
) {
  await db.query(
    `INSERT INTO query_log (id, user_id, entity_id, query_text, result_type)
     VALUES (gen_random_uuid()::text, $1, $2, $3, $4)`,
    [userId, entityId ?? null, queryText ?? null, resultType]
  ).catch(() => {}) // Non-critical; do not block the response.
}

/** Quota status for unauthenticated users (treated as anonymous free) */
export function guestQuotaStatus(): QuotaStatus {
  return {
    used:      0,
    limit:     5,
    remaining: 5,
    blocked:   false,
    resetDate: getPeriodBounds().end,
  }
}

