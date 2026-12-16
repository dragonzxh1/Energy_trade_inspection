import Badge from '@/components/ui/Badge'

import type { WarningResult } from '@/lib/server/warning-lists'

const sourceHosts: Record<string, string> = {
  fca: 'register.fca.org.uk', finma: 'www.finma.ch', sfc: 'www.sfc.hk', mas: 'eservices.mas.gov.sg',
  dfsa: 'www.dfsa.ae', sca: 'www.sca.gov.ae', cma: 'www.cma.gov.om',
}

function regulatorUrl(source: string, value: string) {
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.host === sourceHosts[source] && !url.username && !url.password) return url.href
  } catch { /* Source link is optional. */ }
  return null
}

// Label map: source → display label (middle dot U+00B7)
const LABEL: Record<string, string> = {
  fca:   'FCA \u00B7 UK',
  finma: 'FINMA \u00B7 CH',
  sfc:   'SFC \u00B7 HK',
  mas:   'MAS \u00B7 SG',
  dfsa:  'DFSA \u00B7 Dubai',
  sca:   'SCA \u00B7 UAE',
  cma:   'CMA \u00B7 Oman',
}

export default function WarningBadge({ result }: { result: WarningResult }) {
  const { state, hits, truncated } = result
  const style = { marginTop:'var(--space-2)', color:'var(--text-secondary)', fontSize:13, overflowWrap:'anywhere' as const }
  if (state !== 'available') return <p style={style}>{state === 'empty'
    ? 'No regulatory warning lists have been imported. Regulatory checks are incomplete.'
    : 'Regulatory name check unavailable. Check the regulator directly.'}</p>
  if (!hits.length) return null
  return <section style={style}>
    <p>Regulatory name candidates. No entity type filter applies. Confirm identity and jurisdiction with the regulator.</p>
    {Array.from(new Set(hits.map(hit => hit.source))).map(source => {
      const rows = hits.filter(hit => hit.source === source)
      return <details key={source}>
        <summary style={{cursor:'pointer'}}>
          <Badge label={LABEL[source] ?? source.toUpperCase()} color="var(--accent-amber)" background="rgba(245, 158, 11, 0.12)" size="md" />
          {' '}{rows[0].source_name} ({rows.length})
        </summary>
        <ul>{rows.map((hit,i) => {
          const url = regulatorUrl(source,hit.list_url)
          return <li key={i}>{hit.entity_name} · {hit.jurisdiction} · {hit.warning_type || 'Type unspecified'}{' '}
            {url && <a href={url} target="_blank" rel="noopener noreferrer">Original list ↗</a>}</li>
        })}</ul>
      </details>
    })}
    {truncated && <p>Showing up to 20 candidates per regulator. Review the original lists for more.</p>}
  </section>
}
