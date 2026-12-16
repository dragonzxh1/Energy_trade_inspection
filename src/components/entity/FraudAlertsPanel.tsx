import { checkFraudAlerts, publicResult } from '@/lib/server/fraud-check'
import { NoticeEvidence } from '@/components/notices/NoticeEvidence'

/** Only render inside an unlocked profile. No private relationship data enters public routes. */
export default async function FraudAlertsPanel({ role, name }: {
  role: string
  name?: string | null
}) {
  const result = name?.trim() ? publicResult(await checkFraudAlerts(name)) : null
  return <section style={{marginBottom:'var(--space-5)', overflowWrap:'anywhere'}}>
    <h3>{role} · {name?.trim() || 'Unknown'}</h3>
    {result ? <>
      <p>Checked by name only. A similar name does not identify this party or establish a connection to the listed website.</p>
      <NoticeEvidence result={result} />
    </> : <p>No name available for this role. Industry notices were not checked.</p>}
  </section>
}
