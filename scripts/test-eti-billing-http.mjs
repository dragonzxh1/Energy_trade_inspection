import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'node:net'
import assert from 'node:assert/strict'
import pg from 'pg'
import bcrypt from 'bcryptjs'
import { localStripe } from './lib/eti-test-stripe.mjs'

const url = new URL(process.env.DATABASE_URL)
assert.ok(['postgresql:', 'postgres:'].includes(url.protocol) && url.hostname === '127.0.0.1' &&
  url.pathname === '/eti_billing_test' && !url.search && !url.hash,
  'Only a dedicated local eti_billing_test database is allowed')
assert.ok(existsSync('.next/BUILD_ID'), 'Run the Next.js build first')
assert.ok(!['.env', '.env.local', '.env.production', '.env.production.local'].some(existsSync),
  'Use a clean test checkout with no environment files')
const db = new pg.Pool({ connectionString: url.href, connectionTimeoutMillis: 4000 })
const listener = createServer()
listener.listen(0, '127.0.0.1')
await once(listener, 'listening')
const port = listener.address().port
await new Promise(resolve => listener.close(resolve))
const origin = 'http://127.0.0.1:' + port
const mock = await localStripe(origin)
const user = 'billing-http-' + randomUUID()
const email = user + '@example.invalid'
const password = randomUUID()
const admin = randomUUID()
let cookie = ''

async function request(path, status, init = {}) {
  const res = await fetch(origin + path, { redirect: 'manual', signal: AbortSignal.timeout(15000),
    ...init, headers: { cookie, origin, ...init.headers } })
  assert.equal(res.status, status, path + ' returned ' + res.status + ', expected ' + status)
  return res
}

async function login() {
  cookie = ''
  const csrf = await request('/api/auth/csrf', 200)
  const { csrfToken } = await csrf.json()
  cookie = csrf.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const login = await request('/api/auth/callback/credentials', 200, {
    method: 'POST', headers: { 'X-Auth-Return-Redirect': '1' },
    body: new URLSearchParams({ csrfToken, email, password, callbackUrl: origin + '/account' }),
  })
  cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('authjs.session-token='))
  assert.ok(cookie, 'Local credentials session was not created')
}

const checkout = (status, plan = 'starter', requestOrigin = origin) => request('/api/stripe/checkout', status, {
  method: 'POST', headers: { 'content-type': 'application/json', origin: requestOrigin }, body: JSON.stringify({ plan }),
})
const webhook = (status, event, secret) => {
  const [body, signature] = mock.sign(event, secret)
  return request('/api/stripe/webhook', status, {
    body, method: 'POST', headers: { 'stripe-signature': signature, 'content-type': 'application/json', cookie: '' },
  })
}
async function quota(plan, limit) {
  const result = await (await request('/api/quota', 200)).json()
  assert.equal(result.plan, plan)
  assert.equal(result.quota.limit, limit)
}
async function adminStatus(plan, limit, paid) {
  const headers = { authorization: 'Bearer ' + admin, cookie: '' }
  const { users } = await (await request('/api/admin/users', 200, { headers })).json()
  const row = users.find(r => r.id === user)
  assert.equal(row.plan, plan)
  assert.equal(row.manual_plan, 'free')
  assert.equal(row.stripe_plan, paid)
  assert.equal(row.quota_limit, limit)
  const stats = await (await request('/api/admin/stats', 200, { headers })).json()
  assert.equal(stats.planDistribution[plan], users.filter(r => r.plan === plan).length)
}
async function app(mode, test) {
  const child = spawn(process.execPath, [
    '--require', resolve('scripts/lib/eti-test-stripe-transport.cjs'), resolve('node_modules/next/dist/bin/next'),
    'start', '-H', '127.0.0.1', '-p', String(port),
  ], {
    windowsHide: true,
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^(path|systemroot|windir|temp|tmp|home|userprofile)$/i.test(k))),
      ...mock.fixture, ETI_TEST_STRIPE_PORT: String(mock.port), ETI_STRIPE_MODE: mode,
      NODE_ENV: 'production', NEXT_TELEMETRY_DISABLED: '1', AUTH_SECRET: randomUUID() + randomUUID(),
      AUTH_URL: origin, ADMIN_SECRET: admin, QWEN_API_KEY: 'local-only', QWEN_BASE_URL: 'http://127.0.0.1:1/v1',
      STRIPE_SECRET_KEY: 'sk_test_LegacyIgnored', STRIPE_PRICE_STARTER: 'price_LegacyIgnored',
      STRIPE_WEBHOOK_SECRET: 'whsec_LegacyIgnored',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs += chunk })
  try {
    for (let i = 0; i < 100; i++) {
      assert.equal(child.exitCode, null, 'Next.js stopped during startup')
      try {
        const response = await fetch(origin + '/api/auth/session', { signal: AbortSignal.timeout(1500) })
        if (response.ok) break
      } catch { /* Wait for the isolated listener. */ }
      await delay(150)
    }
    cookie = ''
    await checkout(401)
    await login()
    await quota('free', 5)
    await test()
    assert.ok(![mock.fixture.ETI_STRIPE_SECRET_KEY, mock.fixture.ETI_STRIPE_WEBHOOK_SECRET, password].some(v => logs.includes(v)))
  } catch (err) {
    console.error('Next.js test phase:', mode, mock.calls.slice(-4), logs.split('\n').filter(line => line.includes('[eti-billing]')).slice(-3))
    throw err
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const done = once(child, 'exit')
      child.kill()
      await done
    }
  }
}

try {
  const { rows: [ctx] } = await db.query('SELECT current_database() db, inet_server_addr()::text host')
  assert.equal(ctx.db, 'eti_billing_test')
  assert.equal(ctx.host, '127.0.0.1/32')
  await db.query(`INSERT INTO users(id,email,name,"emailVerified",password_hash,stripe_customer_id)
    VALUES ($1,$2,'ETI test',now(),$3,'cus_legacy_'||$1)`, [user, email, await bcrypt.hash(password, 8)])
  await app('disabled', async () => {
    await checkout(503)
    await webhook(503, mock.event('invoice.paid', { livemode: false }))
    assert.equal(mock.calls.length, 0)
    console.log('PASS disabled: credential login, free quota, checkout and webhook closed, zero Stripe calls')
  })
  await app('sandbox', async () => {
    await checkout(400, 'enterprise')
    await checkout(403, 'starter', 'https://other.example.invalid')
    const response = await (await checkout(200)).json()
    assert.equal(mock.sessions.size, 1)
    const session = [...mock.sessions.values()][0]
    assert.equal(response.url, session.url)
    assert.equal((await (await checkout(200)).json()).url, session.url)
    await checkout(409, 'professional')
    await quota('free', 5)
    const sub = mock.pay(session)
    const completed = mock.event('checkout.session.completed', session)
    await webhook(400, completed, 'whsec_LegacyIgnored')
    await quota('free', 5)
    await webhook(200, completed)
    await webhook(200, completed)
    await quota('starter', 100)
    await adminStatus('starter', 100, 'starter')
    await checkout(409)
    sub.status = 'canceled'
    await webhook(200, mock.event('customer.subscription.deleted', sub))
    await quota('free', 5)
    await adminStatus('free', 5, null)
    const { rows: [stats] } = await db.query('SELECT count(*)::int n FROM eti_billing_events WHERE account_id=$1',
      [mock.fixture.ETI_STRIPE_ACCOUNT_ID])
    assert.equal(stats.n, 2)
    console.log('PASS local SDK via Next.js: login, origin, checkout, invalid signature, replay, admin plan and quota 5 -> 100 -> 5')
  })
} finally {
  try {
    await db.query('DELETE FROM eti_billing_events WHERE account_id=$1 AND NOT livemode', [mock.fixture.ETI_STRIPE_ACCOUNT_ID])
    await db.query('DELETE FROM users WHERE id=$1', [user])
  } finally { await db.end(); mock.close() }
}
