import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import pg from 'pg'

const dbUrl = new URL(process.env.DATABASE_URL)
const base = new URL(process.env.ETI_TEST_BASE_URL)
const loopback = host => ['127.0.0.1','localhost'].includes(host)
if (!loopback(dbUrl.hostname) || !loopback(base.hostname) || dbUrl.search ||
    !dbUrl.pathname.startsWith('/eti_acceptance') || base.protocol !== 'http:') {
  throw new Error('Use a disposable loopback acceptance database and local HTTP app')
}
if (process.env.ADMIN_USER_IDS !== 'eti-acceptance-admin' || !process.env.SYNC_SECRET || !process.env.ADMIN_SECRET ||
    process.env.SYNC_SECRET === process.env.ADMIN_SECRET) {
  throw new Error('Configure test-only ADMIN_USER_IDS=eti-acceptance-admin and two distinct service credentials on the local app and test')
}
const db = new pg.Client({ connectionString: dbUrl.href })
const adminId = 'eti-acceptance-admin'
const ids = [adminId, 'eti-acceptance-ordinary']
const sessions = new Map()

async function request(route, headers) {
  return fetch(new URL(route, base), { headers, redirect: 'manual' })
}
async function assertAccess(id, allowed) {
  const headers = { cookie: `authjs.session-token=${sessions.get(id)}` }
  assert.equal((await request('/api/admin/users', headers)).status, allowed ? 200 : 403)
  for (const route of ['/admin', '/admin/upload']) {
    const res = await request(route, headers)
    assert.equal(res.status, 200)
    const html = await res.text()
    if (allowed) {
      assert.equal(/Access denied/i.test(html), false, route)
      const expected = route === '/admin' ? /<h1[^>]*>\s*Admin\s*<\/h1>/i : /Upload to Dify Workflow/i
      assert.ok(expected.test(html), route + ' did not render the admin view')
    } else assert.ok(/Access denied/i.test(html), route + ' did not render the denied view')
  }
}
const created = []
await db.connect()
try {
  for (const id of ids) {
    const token = randomUUID()
    await db.query('INSERT INTO users(id,email,plan,"emailVerified") VALUES ($1,$2,$3,$4)',
      [id, id + '@example.test', 'starter', id === adminId ? null : new Date()])
    created.push(id)
    await db.query('INSERT INTO sessions("sessionToken","userId",expires) VALUES ($1,$2,now()+interval \'15 minutes\')',[token,id])
    sessions.set(id, token)
  }
  await assertAccess(adminId, false)
  await assertAccess(ids[1], false)
  await db.query('UPDATE users SET "emailVerified"=now() WHERE id=$1',[adminId])
  await assertAccess(adminId, true)
  assert.equal((await request('/api/admin/users')).status, 401)
  assert.equal((await request('/api/admin/sync', { authorization: `Bearer ${process.env.SYNC_SECRET}` })).status, 200)
  assert.equal((await request('/api/admin/users', { authorization: `Bearer ${process.env.SYNC_SECRET}` })).status, 401)
  assert.equal((await request('/api/admin/users', { authorization: `Bearer ${process.env.ADMIN_SECRET}` })).status, 200)
  console.log('Verified administrator, unverified and ordinary users, anonymous requests and scoped services passed page/API checks.')
} finally {
  if (created.length) await db.query('DELETE FROM users WHERE id=ANY($1::text[])',[created])
  await db.end()
}
