import { checkFraudAlerts } from '@/lib/server/fraud-check'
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
  const domain = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/i.test(value)
  if (!domain && (normalizeEntityName(value, true).length < 3 || /\.[a-z]{2,}$/i.test(value))) {
    return reply({ status: 'invalid' }, 400)
  }
  try {
    const result = await checkFraudAlerts(domain ? '' : value, domain ? value : undefined)
    const matches = [...new Set(result.alerts.map(r => r.source === 'fuelscamalert' ? 'fuel'
      : r.source === 'storagespoofing' ? r.list_type === 'whitelist' ? 'directory' : 'storage' : null).filter(Boolean))]
    return reply({
      status: result.status,
      incomplete: result.incomplete, matches, directory: result.whitelisted,
      synced: result.synced,
    })
  } catch {
    return reply({ status: 'incomplete', incomplete: true, matches: [] }, 503)
  }
}
