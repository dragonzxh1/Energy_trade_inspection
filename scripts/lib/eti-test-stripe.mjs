import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import Stripe from 'stripe'

export async function localStripe(origin) {
  const nonce = randomUUID().replaceAll('-', '')
  const fixture = {
    NEXT_PUBLIC_APP_URL: origin,
    DATABASE_URL: process.env.DATABASE_URL,
    ETI_STRIPE_MODE: 'sandbox',
    ETI_STRIPE_ACCOUNT_ID: 'acct_EtiLocal' + nonce,
    ETI_STRIPE_SECRET_KEY: 'sk_test_EtiLocal' + nonce,
    ETI_STRIPE_WEBHOOK_SECRET: 'whsec_EtiLocal' + nonce,
    ETI_STRIPE_PRICE_STARTER: 'price_EtiStarter',
    ETI_STRIPE_PRICE_PROFESSIONAL: 'price_EtiPro',
    ETI_STRIPE_PORTAL_CONFIGURATION: 'bpc_EtiLocal',
  }
  const account = { id: fixture.ETI_STRIPE_ACCOUNT_ID, charges_enabled: true }
  const portal = {
    id: fixture.ETI_STRIPE_PORTAL_CONFIGURATION, active: true, livemode: false,
    metadata: { eti_app: 'etiverify' },
    features: {
      subscription_update: { enabled: false },
      subscription_cancel: { enabled: true },
      payment_method_update: { enabled: true },
    },
  }
  const price = (id, plan, amount) => ({
    object: 'price', id, currency: 'usd', livemode: false, type: 'recurring', unit_amount: amount,
    metadata: { eti_app: 'etiverify', eti_plan: plan }, active: true,
    recurring: { interval: 'month', interval_count: 1, usage_type: 'licensed' },
  })
  const starter = price(fixture.ETI_STRIPE_PRICE_STARTER, 'starter', 9900)
  const pro = price(fixture.ETI_STRIPE_PRICE_PROFESSIONAL, 'professional', 29900)
  const prices = { [starter.id]: starter, [pro.id]: pro }
  const sessions = new Map(), customers = new Map(), subs = new Map()
  const calls = [], errors = [], created = new Map()
  const metadata = (form, prefix = 'metadata') => Object.fromEntries(
    [...form].filter(([k]) => k.startsWith(prefix + '[')).map(([k, v]) => [k.slice(prefix.length + 1, -1), v]))
  const server = createServer(async (req, res) => {
    let payload = ''
    for await (const chunk of req) payload += chunk
    const form = new URLSearchParams(payload)
    const path = req.url.split('?')[0]
    const last = path.split('/').at(-1)
    res.setHeader('content-type', 'application/json')
    const send = obj => {
      assert.ok(obj, 'Unknown local fixture ' + path)
      res.end(JSON.stringify(obj))
    }
    try {
      assert.equal(req.headers.authorization, 'Bearer ' + fixture.ETI_STRIPE_SECRET_KEY)
      assert.equal(req.headers['stripe-version'], '2026-03-25.dahlia')
      calls.push(req.method + ' ' + path)
      if (req.method === 'GET') {
        if (path === '/v1/account') return send(account)
        if (path.startsWith('/v1/prices/')) return send(prices[last])
        if (path === '/v1/billing_portal/configurations/' + portal.id) return send(portal)
        if (path.startsWith('/v1/customers/')) return send(customers.get(last))
        if (path.startsWith('/v1/checkout/sessions/')) return send(sessions.get(last))
        if (path.startsWith('/v1/subscriptions/')) {
          assert.ok(req.url.includes('latest_invoice'))
          return send(subs.get(last))
        }
      }
      assert.equal(req.method, 'POST')
      const key = req.headers['idempotency-key']
      if (created.has(key)) return send(created.get(key))
      if (path === '/v1/customers') {
        assert.match(key, /^eti-customer-/)
        assert.ok(form.get('email').endsWith('@example.invalid'))
        const customer = { id: 'cus_Eti' + nonce + customers.size, livemode: false, metadata: metadata(form) }
        assert.equal(customer.metadata.eti_app, 'etiverify')
        customers.set(customer.id, customer)
        created.set(key, customer)
        return send(customer)
      }
      const customer = customers.get(form.get('customer'))
      assert.ok(customer)
      if (path === '/v1/billing_portal/sessions') {
        assert.equal(form.get('configuration'), portal.id)
        assert.equal(form.get('return_url'), origin + '/account')
        return send({ customer: customer.id, livemode: false, configuration: portal.id, url: 'https://billing.stripe.com/p/session/eti' })
      }
      assert.equal(path, '/v1/checkout/sessions')
      assert.match(key, /^eti-checkout-/)
      assert.equal(form.get('mode'), 'subscription')
      assert.equal(form.get('payment_method_types[0]'), 'card')
      assert.equal(form.get('line_items[0][quantity]'), '1')
      assert.equal(form.get('success_url'), origin + '/upgrade/success?session_id={CHECKOUT_SESSION_ID}')
      assert.equal(form.get('cancel_url'), origin + '/pricing')
      const meta = metadata(form)
      assert.deepEqual(meta, metadata(form, 'subscription_data[metadata]'))
      assert.equal(meta.eti_user, customer.metadata.eti_user)
      assert.equal(prices[form.get('line_items[0][price]')].metadata.eti_plan, meta.eti_plan)
      const id = 'cs_test_Eti' + nonce + sessions.size
      const session = {
        id, metadata: meta, customer: customer.id, mode: form.get('mode'), livemode: false,
        client_reference_id: form.get('client_reference_id'),
        status: 'open', payment_status: 'unpaid', subscription: null,
        url: 'https://checkout.stripe.com/c/pay/' + id,
      }
      sessions.set(id, session)
      created.set(key, session)
      return send(session)
    } catch (err) {
      errors.push(err)
      res.writeHead(400)
      res.end('{"error":{"message":"Local billing fixture rejected request"}}')
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const client = new Stripe(fixture.ETI_STRIPE_SECRET_KEY, {
    apiVersion: '2026-03-25.dahlia', host: '127.0.0.1', port, protocol: 'http', maxNetworkRetries: 0,
  })
  function pay(session) {
    session.subscription = 'sub_Eti' + nonce + subs.size
    session.status = 'complete'
    session.payment_status = 'paid'
    const item = {
      price: structuredClone(session.metadata.eti_plan === 'starter' ? starter : pro),
      quantity: 1, current_period_start: Math.floor(Date.now() / 1000) - 120,
    }
    item.current_period_end = item.current_period_start + 30 * 86400
    const sub = {
      id: session.subscription, livemode: false, customer: session.customer, status: 'active',
      metadata: { ...session.metadata }, items: { data: [item], has_more: false },
      latest_invoice: {
        id: 'in_' + subs.size, livemode: false, customer: session.customer, status: 'paid', currency: 'usd',
        parent: { subscription_details: { subscription: session.subscription } },
        amount_paid: item.price.unit_amount, amount_remaining: 0,
        lines: { data: [{ pricing: { price_details: { price: item.price.id } },
          period: { start: item.current_period_start, end: item.current_period_end } }] },
      },
    }
    subs.set(sub.id, sub)
    return sub
  }
  const event = (type, object, extra = {}) => ({
    object: 'event', type, data: { object }, id: 'evt_' + randomUUID().replaceAll('-', ''), livemode: false, ...extra,
  })
  function sign(event, secret = fixture.ETI_STRIPE_WEBHOOK_SECRET) {
    const body = JSON.stringify(event)
    const signature = client.webhooks.generateTestHeaderString({ payload: body, secret })
    return [body, signature]
  }
  return {
    fixture, client, port, prices, starter, pro, sessions, customers, account, portal, calls, pay, event, sign,
    close() {
      server.close()
      server.closeAllConnections()
      if (errors.length) throw errors[0]
    },
  }
}
