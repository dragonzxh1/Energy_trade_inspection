import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { billingConfig, billingAccess } from '../src/lib/server/account.ts'
import {
  startCheckout, portalUrl, verifyCatalog, applyWebhook, CheckoutConflict, WebhookSignatureError,
} from '../src/lib/stripe.ts'
import { localStripe } from './lib/eti-test-stripe.mjs'

// Never load .env.local or accept a production/forwarded URL. The fixture generates
// a fresh synthetic account, key and webhook secret; all SDK calls use localhost.
const url = new URL(process.env.DATABASE_URL)
if (!['postgresql:', 'postgres:'].includes(url.protocol) || url.hostname !== '127.0.0.1' ||
    url.pathname !== '/eti_billing_test' || url.search || url.hash) {
  throw new Error('Use an isolated local PostgreSQL database named eti_billing_test on 127.0.0.1')
}
const db = new pg.Pool({ connectionString: url.href, max: 6, connectionTimeoutMillis: 4000 })
const user = 'eti-billing-' + randomUUID(), other = 'eti-billing-' + randomUUID()
const mock = await localStripe('http://127.0.0.1:3287')
const { fixture, client, sign, event, calls, starter, pro } = mock
const cfg = billingConfig(fixture)
assert.ok(cfg)
const run = e => applyWebhook(db, cfg, ...sign(e), client)
const access = (base = 'free', scope = cfg, who = user) => billingAccess(db, who, base, scope)
const checkout = (plan = 'starter', who = user) => startCheckout(db, cfg, who, plan, client)
const row = async () => (await db.query('SELECT * FROM eti_billing_customers WHERE account_id=$1 AND user_id=$2',
  [cfg.accountId, user])).rows[0]
const history = async () => (await db.query('SELECT * FROM eti_billing_events WHERE account_id=$1', [cfg.accountId])).rows
let cases = 0
function pass(label) { console.log('ok ' + (++cases) + ' - ' + label) }

try {
  const { rows: [context] } = await db.query('SELECT current_database() db, inet_server_addr()::text host, version() version')
  assert.equal(context.db, 'eti_billing_test')
  assert.equal(context.host, '127.0.0.1/32')
  console.log('PostgreSQL ' + context.version.split(' ')[1].replace(',', '') + ', Stripe SDK on loopback, synthetic data only')
  await db.query(`INSERT INTO users(id,email,plan,stripe_customer_id,stripe_subscription_id)
    VALUES ($1,$1||'@example.invalid','free','cus_legacy_'||$1,'sub_legacy_'||$1),
           ($2,$2||'@example.invalid','professional',NULL,NULL)`, [user, other])
  const legacy = { STRIPE_SECRET_KEY: fixture.ETI_STRIPE_SECRET_KEY, STRIPE_PRICE_STARTER: starter.id,
    STRIPE_PRICE_PROFESSIONAL: pro.id, STRIPE_WEBHOOK_SECRET: fixture.ETI_STRIPE_WEBHOOK_SECRET }
  assert.equal(billingConfig(legacy), null)
  assert.equal(billingConfig({ ...fixture, ETI_STRIPE_MODE: 'disabled', ...legacy }), null)
  assert.equal(await portalUrl(db, cfg, user, client), null)
  assert.equal(calls.length, 0)
  pass('legacy variables and customer IDs cannot enable billing or the portal')
  const live = { ...fixture, NEXT_PUBLIC_APP_URL: 'https://etiverify.com', ETI_STRIPE_MODE: 'live',
    ETI_STRIPE_SECRET_KEY: fixture.ETI_STRIPE_SECRET_KEY.replace('_test_', '_live_') }
  for (const invalid of [
    { NEXT_PUBLIC_APP_URL: 'https://etiverify.com' }, { ETI_STRIPE_MODE: 'live' },
    { ETI_STRIPE_SECRET_KEY: live.ETI_STRIPE_SECRET_KEY }, { ETI_STRIPE_PRICE_STARTER: pro.id },
    { ETI_STRIPE_ACCOUNT_ID: '' }, { ETI_STRIPE_WEBHOOK_SECRET: '' }, { ETI_STRIPE_PORTAL_CONFIGURATION: '' },
    { DATABASE_URL: 'postgres://127.0.0.1/production' }, { DATABASE_URL: 'postgres://remote/eti_billing_test' },
    { DATABASE_URL: 'postgres://127.0.0.1/eti_billing_test?host=remote' },
  ]) assert.equal(billingConfig({ ...fixture, ...invalid }), null)
  assert.equal(billingConfig({ ...live, ETI_STRIPE_SECRET_KEY: cfg.key }), null)
  assert.equal(billingConfig({ ...live, NEXT_PUBLIC_APP_URL: 'https://staging.example.invalid' }), null)
  const temporary = cfg.key.replace('sk_test_', 'rkcs_test_')
  assert.equal(billingConfig({ ...fixture, ETI_STRIPE_SECRET_KEY: temporary })?.live, false)
  assert.equal(billingConfig({ ...live, ETI_STRIPE_SECRET_KEY: temporary }), null)
  assert.equal(billingConfig({ ...live, ETI_STRIPE_SECRET_KEY: temporary.replace('_test_', '_live_') }), null)
  assert.equal(billingConfig(live)?.live, true)
  pass('explicit account, key mode, dedicated local database, portal, origin and distinct prices required')
  await verifyCatalog(cfg, client)
  mock.account.id = 'acct_OtherProject'
  await assert.rejects(checkout(), /verification failed/)
  mock.account.id = cfg.accountId
  for (const invalid of [{ unit_amount: 990 }, { currency: 'eur' }, { livemode: true }, { active: false },
    { metadata: { eti_app: 'other', eti_plan: 'starter' } }, { recurring: { interval: 'year' } }]) {
    const old = structuredClone(starter)
    Object.assign(starter, invalid)
    await assert.rejects(checkout(), /verification failed/)
    Object.assign(starter, old)
  }
  mock.portal.features.subscription_update.enabled = true
  await assert.rejects(checkout(), /verification failed/)
  mock.portal.features.subscription_update.enabled = false
  await assert.rejects(checkout('starter', other), CheckoutConflict)
  assert.ok(!calls.some(c => c.startsWith('POST')))
  pass('wrong account, price, currency, mode, interval, owner, portal or existing grant blocked before Stripe writes')

  const checkouts = await Promise.all([checkout(), checkout(), checkout()])
  assert.equal(new Set(checkouts).size, 1)
  assert.equal(mock.customers.size, 1)
  assert.equal(mock.sessions.size, 1)
  assert.equal(calls.filter(c => c === 'POST /v1/checkout/sessions').length, 1)
  assert.equal((await access()).plan, 'free')
  const session = mock.sessions.get((await row()).checkout_id)
  assert.equal(session.customer, (await row()).customer_id)
  assert.equal(session.url, checkouts[0])
  await assert.rejects(checkout('professional'), CheckoutConflict)
  pass('concurrent requests create one customer and one pending checkout, no entitlement yet')

  const complete = obj => event('checkout.session.completed', obj)
  const [body, sig] = sign(complete(session))
  await assert.rejects(applyWebhook(db, cfg, body + ' ', sig, client), WebhookSignatureError)
  await assert.rejects(applyWebhook(db, cfg, ...sign(complete(session), 'whsec_OtherApp'), client), WebhookSignatureError)
  assert.equal(await run(complete(session)), 'ignored')
  const sub = mock.pay(session)
  const snapshot = complete(structuredClone(session))
  const count = calls.length
  for (const ev of [
    { ...snapshot, account: 'acct_OtherApp' },
    { ...snapshot, livemode: true },
    complete({ ...session, livemode: true }),
    complete({ ...session, customer: 'cus_legacy_' + user }),
    complete({ ...session, id: 'cs_Other' }),
    event('not.handled', session),
  ]) assert.equal(await run(ev), 'ignored')
  assert.equal(calls.length, count)
  assert.equal((await history()).length, 0)
  pass('raw signed payload, signing key, environment, account, customer, checkout and paid status verified')

  const inv = sub.latest_invoice, item = sub.items.data[0]
  for (const [object, key, invalid] of [
    [sub, 'customer', 'cus_NotETI'], [sub.metadata, 'eti_user', other], [sub.metadata, 'eti_attempt', 'old'],
    [item, 'price', pro], [item, 'quantity', 2], [inv, 'status', 'open'], [inv, 'amount_paid', 0],
    [inv.parent.subscription_details, 'subscription', 'sub_wrong'], [inv.lines.data[0].period, 'end', 1],
  ]) {
    const original = object[key]
    object[key] = invalid
    await assert.rejects(run(snapshot), /ETI (billing verification failed|invoice still settling)/)
    object[key] = original
    assert.equal((await history()).length, 0)
    assert.equal((await access()).plan, 'free')
  }
  pass('customer, attempt, user, actual price and paid invoice mismatch roll back, allowing a corrected retry')
  assert.deepEqual((await Promise.all([run(snapshot), run(snapshot)])).sort(), ['duplicate', 'processed'])
  assert.equal((await history()).length, 1)
  const state = await access()
  assert.deepEqual(state, { plan: 'starter', managed: true, paid: true, checkoutId: session.id })
  assert.equal((await access('professional')).plan, 'professional')
  assert.equal((await access('free', { ...cfg, live: true })).plan, 'free')
  assert.equal((await access('free', { ...cfg, accountId: 'acct_Other' })).plan, 'free')
  assert.equal((await access('free', null)).plan, 'free')
  assert.equal((await access('free', cfg, other)).checkoutId, null)
  await assert.rejects(checkout(), CheckoutConflict)
  pass('paid activation is idempotent under parallel delivery and scoped by account, mode and user')

  assert.equal(await portalUrl(db, cfg, user, client), 'https://billing.stripe.com/p/session/eti')
  const customer = mock.customers.get(session.customer)
  customer.metadata.eti_user = other
  await assert.rejects(portalUrl(db, cfg, user, client), /verification failed/)
  customer.metadata.eti_user = user
  assert.equal(await portalUrl(db, cfg, other, client), null)
  pass('portal opens only for the verified ETI customer with a scoped subscription')

  const priorEnd = (await row()).paid_until
  const delayed = event('customer.subscription.updated', structuredClone(sub))
  sub.status = 'past_due'
  inv.status = 'open'
  const failure = event('invoice.payment_failed', structuredClone(inv))
  assert.equal(await run(failure), 'processed')
  assert.deepEqual((await row()).paid_until, priorEnd)
  await db.query("UPDATE eti_billing_customers SET paid_until=now()-interval '1 second' WHERE user_id=$1", [user])
  assert.equal((await access()).plan, 'free')
  assert.equal((await access()).managed, true)
  pass('failed renewal adds no time, expired entitlement lapses even without a cancellation webhook')
  sub.status = 'active'
  inv.id = 'in_renewed'
  inv.status = 'paid'
  item.current_period_start = item.current_period_end
  item.current_period_end += 30 * 86400
  inv.lines.data[0].period = { start: item.current_period_start, end: item.current_period_end }
  assert.equal(await run(event('invoice.paid', inv)), 'processed')
  assert.equal((await row()).paid_until.getTime(), priorEnd.getTime() + 30 * 86400000)
  assert.equal(await run({ ...failure, id: 'evt_delayed_failure' }), 'processed')
  assert.equal((await access()).plan, 'starter')
  pass('invoice.paid extends access and a delayed failure reads the current subscription')
  sub.status = 'canceled'
  const cancellation = event('customer.subscription.deleted', sub)
  assert.equal(await run(cancellation), 'processed')
  assert.equal(await run(delayed), 'processed')
  assert.equal((await access()).plan, 'free')
  assert.equal((await access('enterprise')).plan, 'enterprise')
  assert.equal((await row()).paid_until, null)
  pass('cancellation revokes only the scoped grant, delayed active event cannot restore it')
  await checkout('professional')
  const expired = mock.sessions.get((await row()).checkout_id)
  expired.status = 'expired'
  await checkout('professional')
  const next = mock.sessions.get((await row()).checkout_id)
  assert.notEqual(expired.id, next.id)
  assert.equal(next.customer, session.customer)
  assert.equal(mock.customers.size, 1)
  const replacement = mock.pay(next)
  assert.equal(await run(event('invoice.paid', replacement.latest_invoice)), 'processed')
  assert.equal((await access()).plan, 'professional')
  assert.equal(await run(event('customer.subscription.deleted', sub)), 'ignored')
  assert.equal(await run(complete(session)), 'ignored')
  assert.equal((await access()).plan, 'professional')
  pass('retry after expiry and invoice-first activation work, previous deletion cannot cancel a replacement')
  const { rows: [legacyRow] } = await db.query(
    'SELECT plan,stripe_customer_id,stripe_subscription_id FROM users WHERE id=$1', [user])
  assert.deepEqual(legacyRow, { plan: 'free', stripe_customer_id: 'cus_legacy_' + user, stripe_subscription_id: 'sub_legacy_' + user })
  const { rows: [grant] } = await db.query('SELECT plan FROM users WHERE id=$1', [other])
  assert.equal(grant.plan, 'professional')
  assert.ok(!JSON.stringify(await history()).includes('example.invalid'))
  pass('legacy identifiers and manual plans unchanged, no raw webhook history')
  console.log('PASS: ' + cases + ' groups, ' + calls.length + ' local Stripe SDK requests')
} finally {
  try {
    await db.query('DELETE FROM eti_billing_events WHERE account_id=$1 AND NOT livemode', [cfg.accountId])
    await db.query('DELETE FROM users WHERE id IN ($1,$2)', [user, other])
  } finally { await db.end(); mock.close() }
}
