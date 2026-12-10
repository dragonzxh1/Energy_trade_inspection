import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isHumanAdmin, isAdminAuthorized } from '../src/lib/server/admin-auth.ts'

test('administrative access requires a verified, explicitly authorized identity or an appropriately scoped service credential', () => {
  // All identities and configuration below belong only to this test process.
  for (const key of ['ADMIN_USER_IDS', 'ADMIN_EMAILS', 'ADMIN_SECRET', 'SYNC_SECRET']) delete process.env[key]
  const request = (token) => ({ headers: new Headers(token ? { authorization: `Bearer ${token}` } : {}) })
  const admin = { id: 'fixture-admin', email: 'Admin@example.test', emailVerified: new Date(0) }
  const ordinary = { ...admin, id: 'fixture-ordinary', email: 'ordinary@example.test' }
  assert.equal(isAdminAuthorized(request(), null).authorized, false)
  assert.equal(isHumanAdmin(admin), false)
  process.env.ADMIN_EMAILS = 'admin@example.test'
  assert.equal(isHumanAdmin(admin), true)
  assert.equal(isHumanAdmin({ ...admin, emailVerified: null }), false)
  assert.equal(isAdminAuthorized(request(), ordinary).authorized, false)
  process.env.ADMIN_USER_IDS = 'fixture-admin'
  assert.equal(isAdminAuthorized(request(), admin).authorized, true)
  assert.equal(isHumanAdmin({ ...admin, id: ordinary.id }), false)
  process.env.SYNC_SECRET = 'sync-fixture'
  process.env.ADMIN_SECRET = 'admin-fixture'
  assert.equal(isAdminAuthorized(request('sync-fixture'), null, 'sync').authorized, true)
  assert.equal(isAdminAuthorized(request('sync-fixture'), null).authorized, false)
  assert.equal(isAdminAuthorized(request('admin-fixture'), null).authorized, true)
  assert.equal(isAdminAuthorized(request('other-fixture'), null, 'sync').authorized, false)
})
