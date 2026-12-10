import type { NextRequest } from 'next/server'

interface AdminUser {
  id?: string | null
  email?: string | null
  emailVerified?: Date | null
}

function allowlist(value?: string): string[] {
  return (value ?? '').split(',').map(entry => entry.trim()).filter(Boolean)
}

export function isHumanAdmin(user?: AdminUser | null): boolean {
  if (!user?.id || !user.emailVerified) return false
  const ids = allowlist(process.env.ADMIN_USER_IDS)
  if (ids.length) return ids.includes(user.id)
  const email = user.email?.trim().toLowerCase()
  return Boolean(email && allowlist(process.env.ADMIN_EMAILS).some(entry => entry.toLowerCase() === email))
}

export function isAdminAuthorized(req: Pick<NextRequest, 'headers'>, user?: AdminUser | null, scope: 'admin' | 'sync' = 'admin') {
  const bearer = req.headers.get('authorization')
  const secrets = scope === 'sync' ? [process.env.ADMIN_SECRET, process.env.SYNC_SECRET] : [process.env.ADMIN_SECRET]
  if (secrets.some(secret => secret && bearer === `Bearer ${secret}`)) {
    return { authorized: true, reason: 'bearer_valid' } as const
  }
  if (isHumanAdmin(user)) return { authorized: true, reason: 'admin_user' } as const
  return { authorized: false, reason: user?.id ? 'not_admin' : 'no_session' } as const
}
