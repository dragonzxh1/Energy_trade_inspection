import { bareHost } from '@/lib/verification'
import { checkPublicNotices, publicResult } from '@/lib/server/fraud-check'
import { normalizeEntityName } from '@/lib/server/normalize'

function reply(body: unknown, status = 200) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex' } })
}

export async function POST(request: Request) {
  if (!request.headers.get('content-type')?.startsWith('application/json') ||
      Number(request.headers.get('content-length')) > 2048) return reply({ status: 'invalid' }, 400)
  const body = await request.json().catch(() => null)
  const value = typeof body?.value === 'string' ? body.value.trim() : ''
  if (!value || value.length > 253 || /[@/:?#]/.test(value)) return reply({ status: 'invalid' }, 400)
  const domain = bareHost(value)
  if (!domain && (normalizeEntityName(value, true).length < 3 || /\.[a-z]{2,}$/i.test(value))) {
    return reply({ status: 'invalid' }, 400)
  }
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
