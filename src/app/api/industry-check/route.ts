import { bareHost } from '@/lib/verification'
import { checkPublicNotices, publicResult } from '@/lib/server/fraud-check'
import { normalizeEntityName } from '@/lib/server/normalize'
import { auth } from '@/auth'
import { consumeQuota } from '@/lib/server/quota'

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } })
}

export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user?.id) return reply({ status: 'signin', error: 'Authentication required.' }, 401)
  if (!request.headers.get('content-type')?.startsWith('application/json') ||
      Number(request.headers.get('content-length')) > 2048) return reply({ status: 'invalid' }, 400)
  const body = await request.json().catch(() => null)
  const value = typeof body?.value === 'string' ? body.value.trim() : ''
  if (!value || value.length > 253 || /[@/:?#]/.test(value)) return reply({ status: 'invalid' }, 400)
  const domain = bareHost(value)
  if (!domain && (normalizeEntityName(value, true).length < 3 || /\.[a-z]{2,}$/i.test(value))) {
    return reply({ status: 'invalid' }, 400)
  }
  const quota = await consumeQuota(session.user.id, session.user.plan ?? 'free', undefined, value)
  if (quota.verificationRequired) return reply({ status: 'verify', error: 'Email verification required.' }, 403)
  if (quota.blocked) return reply({ status: 'blocked', error: 'Monthly query limit reached.' }, 429)
  try {
    const result = await checkPublicNotices(domain ? '' : value, domain ?? undefined)
    const matches = [...new Set(result.alerts.map(r => r.source === 'fuelscamalert' ? 'fuel'
      : r.source === 'storagespoofing' ? r.list_type === 'whitelist' ? 'directory' : 'storage' : null).filter(Boolean))]
    return reply({
      ...publicResult(result), matches,
    })
  } catch {
    return reply({ status: 'incomplete', incomplete: true, matches: [] }, 503)
  }
}
