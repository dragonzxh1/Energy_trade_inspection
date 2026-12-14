import type { Pool } from 'pg'

export type PaidPlan = 'starter' | 'professional'
export interface BillingConfig {
  accountId: string
  live: boolean
  origin: string
  key: string
  webhookSecret: string
  prices: Record<PaidPlan, string>
  portal: string
}

// No aliases to STRIPE_*. Those credentials and users.stripe_* are unscoped.
export function billingConfig(env: Record<string, string | undefined> = process.env): BillingConfig | null {
  const live = env.ETI_STRIPE_MODE === 'live'
  if (!live && env.ETI_STRIPE_MODE !== 'sandbox') return null
  const origin = env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, '') ?? ''
  if (live) {
    if (origin !== 'https://etiverify.com') return null
  } else {
    if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin)) return null
    try {
      const url = new URL(env.DATABASE_URL ?? '')
      if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
          !['127.0.0.1', 'localhost'].includes(url.hostname) ||
          !/^\/eti_billing_(test|sandbox)$/.test(url.pathname) || url.search) return null
    } catch { return null }
  }
  const accountId = env.ETI_STRIPE_ACCOUNT_ID ?? ''
  const key = env.ETI_STRIPE_SECRET_KEY ?? ''
  const keyPattern = live ? /^(sk|rk)_live_[a-zA-Z0-9]+$/ : /^(sk|rk|rkcs)_test_[a-zA-Z0-9]+$/
  const webhookSecret = env.ETI_STRIPE_WEBHOOK_SECRET ?? ''
  const starter = env.ETI_STRIPE_PRICE_STARTER ?? ''
  const professional = env.ETI_STRIPE_PRICE_PROFESSIONAL ?? ''
  const portal = env.ETI_STRIPE_PORTAL_CONFIGURATION ?? ''
  if (!/^acct_[a-zA-Z0-9]+$/.test(accountId) ||
      !keyPattern.test(key) ||
      !/^whsec_[a-zA-Z0-9]+$/.test(webhookSecret) || !/^bpc_[a-zA-Z0-9]+$/.test(portal) ||
      !/^price_[a-zA-Z0-9]+$/.test(starter) || !/^price_[a-zA-Z0-9]+$/.test(professional) ||
      starter === professional) return null
  return { accountId, live, origin, key, webhookSecret, prices: { starter, professional }, portal }
}

const rank = ['free', 'starter', 'professional', 'enterprise']

export function planWithSubscription(grant: string, paid: string | null) {
  return paid && rank.indexOf(paid) > rank.indexOf(grant) ? paid : grant
}

export function queryLimit(plan: string) {
  if (plan === 'professional' || plan === 'enterprise') return Infinity
  return plan === 'starter' ? 100 : 5
}

// Only this ETI account and mode can contribute an entitlement. Expiry does not
// depend on a cancellation webhook being delivered, or on a user signing in again.
export async function billingAccess(db: Pool, userId: string, base: string, config = billingConfig()) {
  const fallback = { plan: base, managed: false, checkoutId: null as string | null, paid: false }
  if (!config) return fallback
  const { rows: [row] } = await db.query<{
    checkout_plan: PaidPlan; checkout_id: string; managed: boolean; paid: boolean
  }>(`
    SELECT checkout_plan, checkout_id, subscription_id IS NOT NULL AS managed,
           COALESCE(paid_until > now(), false) AS paid
      FROM eti_billing_customers
     WHERE account_id=$1 AND livemode=$2 AND user_id=$3`,
  [config.accountId, config.live, userId])
  if (!row) return fallback
  return {
    plan: planWithSubscription(base, row.paid ? row.checkout_plan : null),
    managed: row.managed,
    checkoutId: row.checkout_id,
    paid: row.paid,
  }
}
