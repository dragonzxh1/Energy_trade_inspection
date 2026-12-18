import { listNotices } from '@/lib/server/notice-catalog'
import { inputHost } from '@/lib/verification'
import { auth } from '@/auth'
import { consumeQuota } from '@/lib/server/quota'

const reply = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' },
})

export async function POST(request: Request) {
  const session = await auth()
  if (!session?.user?.id) return reply({ error: 'Authentication required.' }, 401)
  if (!request.headers.get('content-type')?.startsWith('application/json') ||
      Number(request.headers.get('content-length')) > 4096) return reply({ error: 'invalid' }, 400)
  const body = await request.json().catch(() => null)
  const { kind, value, filter, page } = body ?? {}
  if (!['storage','directory','fuel'].includes(kind) || !['all','host','name','conflict'].includes(filter)
    || !Number.isInteger(page) || page < 1 || page > 10000 || typeof value !== 'string'
    || value.length > 253 || value.includes('@') || (/[:/?#]/.test(value) && !inputHost(value))) {
    return reply({ error: 'invalid' }, 400)
  }
  const quota = await consumeQuota(session.user.id, session.user.plan ?? 'free', undefined, value.trim() || kind)
  if (quota.verificationRequired) return reply({ error: 'Email verification required.' }, 403)
  if (quota.blocked) return reply({ error: 'Monthly query limit reached.' }, 429)
  try {
    return reply(await listNotices(kind,filter,value.trim(),page))
  } catch {
    return reply({ error: 'unavailable' }, 503)
  }
}
