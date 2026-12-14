import { createHash } from 'node:crypto'
import Stripe from 'stripe'
import type { Pool, PoolClient } from 'pg'
import type { BillingConfig, PaidPlan } from './server/account'

const APP = 'etiverify'
const monthlyCents = { starter: 9900, professional: 29900 }

interface CustomerRow {
  user_id: string
  customer_id: string
  subscription_id: string | null
  attempt_id: string
  checkout_id: string
  checkout_plan: PaidPlan
  status: string
}

export function stripeClient(config: BillingConfig) {
  return new Stripe(config.key, {
    apiVersion: '2026-03-25.dahlia',
    timeout: 6500,
    maxNetworkRetries: 1,
  })
}

export class CheckoutConflict extends Error {}
export class WebhookSignatureError extends Error {}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('ETI billing verification failed')
}

function id(value: string | { id?: string } | null | undefined) {
  return typeof value === 'string' ? value : value?.id
}

function redirectUrl(url: string | null, host: string) {
  check(url && new URL(url).origin === 'https://' + host)
  return url
}

async function verifyAccount(config: BillingConfig, stripe: Stripe, requireCharges = false) {
  const account = await stripe.accounts.retrieveCurrent()
  check(account.id === config.accountId && (!config.live || !requireCharges || account.charges_enabled))
}

function verifyPrice(price: Stripe.Price, config: BillingConfig, plan: PaidPlan) {
  check(price.id === config.prices[plan] && price.livemode === config.live &&
    price.metadata?.eti_app === APP && price.metadata?.eti_plan === plan &&
    price.currency === 'usd' && price.unit_amount === monthlyCents[plan] &&
    price.type === 'recurring' && price.recurring?.interval === 'month' &&
    price.recurring.interval_count === 1 && price.recurring.usage_type === 'licensed')
}

async function verifyPortal(config: BillingConfig, stripe: Stripe) {
  const portal = await stripe.billingPortal.configurations.retrieve(config.portal)
  check(portal.id === config.portal && portal.livemode === config.live && portal.active &&
    portal.metadata?.eti_app === APP && !portal.features.subscription_update.enabled &&
    portal.features.subscription_cancel.enabled && portal.features.payment_method_update.enabled)
}

// Read-only. Run before opening either environment to customers.
export async function verifyCatalog(config: BillingConfig, stripe = stripeClient(config)) {
  await verifyAccount(config, stripe, true)
  await verifyPortal(config, stripe)
  for (const plan of ['starter', 'professional'] as const) {
    const price = await stripe.prices.retrieve(config.prices[plan])
    check(price.active)
    verifyPrice(price, config, plan)
  }
}

async function transaction<T>(db: Pool, work: (tx: PoolClient) => Promise<T>) {
  const tx = await db.connect()
  try {
    await tx.query('BEGIN')
    await tx.query("SET LOCAL lock_timeout = '8s'")
    const value = await work(tx)
    await tx.query('COMMIT')
    return value
  } catch (error) {
    await tx.query('ROLLBACK')
    throw error
  } finally {
    tx.release()
  }
}

function customerMatches(customer: Stripe.Customer | Stripe.DeletedCustomer, config: BillingConfig, userId: string) {
  return !customer.deleted && customer.livemode === config.live &&
    customer.metadata.eti_app === APP && customer.metadata.eti_user === userId
}

function matchesAttempt(metadata: Stripe.Metadata | null, row: CustomerRow) {
  return metadata?.eti_app === APP && metadata.eti_user === row.user_id &&
    metadata.eti_attempt === row.attempt_id && metadata.eti_plan === row.checkout_plan
}

function verifySession(session: Stripe.Checkout.Session, config: BillingConfig, row: CustomerRow) {
  check(session.id === row.checkout_id && session.mode === 'subscription' &&
    session.livemode === config.live && id(session.customer) === row.customer_id &&
    session.client_reference_id === row.user_id && matchesAttempt(session.metadata, row))
}

export async function startCheckout(
  db: Pool, config: BillingConfig, userId: string, plan: PaidPlan, stripe = stripeClient(config),
) {
  await verifyAccount(config, stripe, true)
  const price = await stripe.prices.retrieve(config.prices[plan])
  check(price.active)
  verifyPrice(price, config, plan)
  await verifyPortal(config, stripe)
  return transaction(db, async tx => {
    const scope = [config.accountId, config.live, userId]
    // Serialize first checkout too, before a scoped customer row exists.
    await tx.query('SELECT pg_advisory_xact_lock(75201, hashtext($1))', [userId])
    const { rows: [user] } = await tx.query<{ plan: string; email: string }>(
      'SELECT plan, email FROM users WHERE id=$1', [userId])
    check(user)
    if (user.plan !== 'free') throw new CheckoutConflict('Your account already has a plan.')
    const { rows: [prior] } = await tx.query<CustomerRow>(
      'SELECT * FROM eti_billing_customers WHERE account_id=$1 AND livemode=$2 AND user_id=$3 FOR UPDATE', scope)
    if (prior?.subscription_id && !['canceled', 'incomplete_expired'].includes(prior.status)) {
      throw new CheckoutConflict('Manage your existing subscription in Account.')
    }
    if (prior && !prior.subscription_id) {
      const existing = await stripe.checkout.sessions.retrieve(prior.checkout_id)
      verifySession(existing, config, prior)
      if (existing.status === 'open' && prior.checkout_plan === plan) {
        return redirectUrl(existing.url, 'checkout.stripe.com')
      }
      if (existing.status !== 'expired') {
        throw new CheckoutConflict('An earlier checkout is still open or processing. Check your account before trying again.')
      }
    }

    // Stable retry keys cover failures after a Stripe write but before COMMIT.
    const hash = (parts: unknown[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
    const owner = { eti_app: APP, eti_user: userId }
    const customer = prior
      ? await stripe.customers.retrieve(prior.customer_id)
      : await stripe.customers.create({ email: user.email, metadata: owner },
          { idempotencyKey: 'eti-customer-' + hash(scope) })
    check(customerMatches(customer, config, userId) && (!prior || customer.id === prior.customer_id))
    const attempt = hash([...scope, customer.id, prior?.checkout_id, plan])
    const metadata = { ...owner, eti_attempt: attempt, eti_plan: plan }
    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      customer: customer.id,
      client_reference_id: userId,
      payment_method_types: ['card'],
      line_items: [{ price: price.id, quantity: 1 }],
      success_url: config.origin + '/upgrade/success?session_id={CHECKOUT_SESSION_ID}',
      cancel_url: config.origin + '/pricing',
      metadata,
      subscription_data: { metadata },
    }, { idempotencyKey: 'eti-checkout-' + attempt })
    verifySession(session, config, {
      user_id: userId, customer_id: customer.id, attempt_id: attempt, checkout_id: session.id,
      checkout_plan: plan, subscription_id: null, status: 'pending',
    })
    check(session.status === 'open')
    const url = redirectUrl(session.url, 'checkout.stripe.com')
    await tx.query(`
      INSERT INTO eti_billing_customers (account_id,livemode,user_id,customer_id,attempt_id,checkout_id,checkout_plan)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (account_id,livemode,user_id) DO UPDATE SET
        attempt_id=EXCLUDED.attempt_id, checkout_id=EXCLUDED.checkout_id, checkout_plan=EXCLUDED.checkout_plan,
        subscription_id=NULL, status='pending', paid_until=NULL, invoice_id=NULL, updated_at=now()`,
    [...scope, customer.id, attempt, session.id, plan])
    return url
  })
}

export async function portalUrl(db: Pool, config: BillingConfig, userId: string, stripe = stripeClient(config)) {
  const { rows: [row] } = await db.query<CustomerRow>(`
    SELECT * FROM eti_billing_customers
    WHERE account_id=$1 AND livemode=$2 AND user_id=$3 AND subscription_id IS NOT NULL`,
  [config.accountId, config.live, userId])
  if (!row) return null
  await verifyAccount(config, stripe)
  await verifyPortal(config, stripe)
  const customer = await stripe.customers.retrieve(row.customer_id)
  check(customer.id === row.customer_id && customerMatches(customer, config, userId))
  const portal = await stripe.billingPortal.sessions.create({
    customer: row.customer_id, configuration: config.portal, return_url: config.origin + '/account',
  })
  check(portal.livemode === config.live && id(portal.customer) === row.customer_id &&
    id(portal.configuration) === config.portal)
  return redirectUrl(portal.url, 'billing.stripe.com')
}

// Snapshot events only. Treat the signed payload as a pointer. Resolve the current
// subscription under the same customer lock to handle delayed and out-of-order retries.
function eventTarget(event: Stripe.Event) {
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const session = event.data.object
      if (session.mode !== 'subscription' || session.payment_status !== 'paid') return null
      return { customer: id(session.customer), subscription: id(session.subscription), checkout: session.id }
    }
    case 'invoice.paid':
    case 'invoice.payment_failed': {
      const invoice = event.data.object
      return { customer: id(invoice.customer), subscription: id(invoice.parent?.subscription_details?.subscription) }
    }
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed': {
      const sub = event.data.object
      return { customer: id(sub.customer), subscription: sub.id }
    }
    default: return null
  }
}

function paidPeriod(sub: Stripe.Subscription, config: BillingConfig, row: CustomerRow) {
  const item = sub.items.data[0]
  check(item && sub.items.data.length === 1 && !sub.items.has_more && item.quantity === 1)
  verifyPrice(item.price, config, row.checkout_plan)
  const invoice = sub.latest_invoice
  if (!invoice || typeof invoice === 'string' || invoice.status !== 'paid') return null
  check(invoice.livemode === config.live && id(invoice.customer) === row.customer_id &&
    id(invoice.parent?.subscription_details?.subscription) === sub.id &&
    invoice.currency === 'usd' && invoice.amount_paid >= monthlyCents[row.checkout_plan] &&
    invoice.amount_remaining === 0 && invoice.lines.data.some(line =>
      id(line.pricing?.price_details?.price) === item.price.id &&
      line.period.start === item.current_period_start && line.period.end === item.current_period_end))
  return { until: new Date(item.current_period_end * 1000), invoice: invoice.id }
}

export async function applyWebhook(
  db: Pool, config: BillingConfig, body: string, signature: string, stripe = stripeClient(config),
) {
  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, config.webhookSecret)
  } catch {
    throw new WebhookSignatureError()
  }
  if (event.livemode !== config.live || (event.account && event.account !== config.accountId) ||
      !event.id || !event.data?.object || !('livemode' in event.data.object) || event.data.object.livemode !== config.live) return 'ignored'
  const target = eventTarget(event)
  if (!target?.customer || !target.subscription) return 'ignored'
  const subId = target.subscription
  return transaction(db, async tx => {
    const scope = [config.accountId, config.live, target.customer]
    const { rows: [row] } = await tx.query<CustomerRow>(`
      SELECT * FROM eti_billing_customers WHERE account_id=$1 AND livemode=$2 AND customer_id=$3 FOR UPDATE`, scope)
    if (!row || (target.checkout && target.checkout !== row.checkout_id) ||
        (row.subscription_id && row.subscription_id !== subId)) return 'ignored'
    const claim = await tx.query(`
      INSERT INTO eti_billing_events(account_id,livemode,event_id,event_type)
      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`, [config.accountId, config.live, event.id, event.type])
    if (!claim.rowCount) return 'duplicate'
    await verifyAccount(config, stripe)
    if (!row.subscription_id) {
      const session = await stripe.checkout.sessions.retrieve(row.checkout_id)
      verifySession(session, config, row)
      if (id(session.subscription) !== subId) {
        if (!session.subscription && event.type === 'invoice.paid') throw new Error('ETI checkout still settling')
        return 'ignored'
      }
      if (session.status !== 'complete' || session.payment_status !== 'paid') {
        if (event.type === 'invoice.paid' || target.checkout) throw new Error('ETI checkout still settling')
        return 'ignored'
      }
    }
    const sub = await stripe.subscriptions.retrieve(subId, { expand: ['latest_invoice'] })
    check(sub.id === subId && sub.livemode === config.live && id(sub.customer) === row.customer_id &&
      matchesAttempt(sub.metadata, row))
    const paid = sub.status === 'active' ? paidPeriod(sub, config, row) : null
    if (sub.status === 'active' && !paid && (target.checkout || event.type === 'invoice.paid')) {
      throw new Error('ETI invoice still settling')
    }
    // Failed renewals never add time. Terminal cancellation immediately removes
    // only the matching ETI entitlement. Administrative grants remain untouched.
    const revoke = ['canceled', 'incomplete_expired', 'paused', 'unpaid'].includes(sub.status)
    await tx.query(`
      UPDATE eti_billing_customers SET
        subscription_id=$4, status=$5, updated_at=now(),
        paid_until=CASE WHEN $6 THEN NULL ELSE COALESCE($7::timestamptz,paid_until) END,
        invoice_id=CASE WHEN $6 THEN NULL ELSE COALESCE($8::text,invoice_id) END
      WHERE account_id=$1 AND livemode=$2 AND customer_id=$3`,
    [...scope, sub.id, sub.status, revoke, paid?.until ?? null, paid?.invoice ?? null])
    return 'processed'
  })
}
