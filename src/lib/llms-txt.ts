import { guides, references, guideReviewDate } from '@/lib/guides'
import { site } from '@/lib/public-site'

// A retrieval engine that reads llms.txt should get the same facts the pages carry:
// what this site is, which question each guide answers, and where the primary source
// sits. Nothing here is written for the file alone.

export const llmsUpdated = '2026-12-18'

export const llmsSummary = `ETI Verify (Energy Trade Inspection) — counterparty and trade screening for energy traders.

What it does:
- Screens companies, vessels and terminals against OFAC SDN, the EU Financial Sanctions Framework and the UN consolidated lists.
- Gives each entity an Authenticity Score from 0 to 100, built from entity existence, asset reality, trading history, document consistency and reputation signals.
- Checks a domain or sender address against imported fuel and terminal warnings, including the Rotterdam Storage Spoofing list.
- Runs a paid trade check covering seller, tanker IMO number and loading port together.
- Extracts parties from an uploaded contract or invoice and screens them.

Data: ${references.trade[0]}, ${references.ofac[0]}, ${references.storage[0]}, ${references.sgs[0]}, ${references.imo[0]}, ${references.psc[0]}, ${references.iata[0]}, ${references.bills[0]}, ${references.fuel[0]}, ${references.email[0]}, ${references.cargo[0]}.

Limits worth stating plainly: no ETI report establishes the existence of a cargo, a booking, or a bank account, and a clean warning search only covers the notices that were checked. Sanctions must be confirmed separately with the issuing authority.

Contact: support@etiverify.com. Corrections should include a public source and the page URL, and should omit personal documents and contracts.

Not to be confused with EITI, the Extractive Industries Transparency Initiative, or with ETI Geochemistry.
`

export function llmsIndex() {
  const lines: string[] = []
  lines.push('# ETI Verify')
  lines.push('')
  lines.push(`> ${llmsSummary.split('\n').slice(0, 2).join(' ')}`)
  lines.push('')
  lines.push('## Guides')
  lines.push('')
  lines.push('Each guide answers one buyer question and cites the source it relies on.')
  lines.push('')
  for (const guide of guides) {
    const [title, answer] = guide.en
    lines.push(`- [${title}](${site}${guide.path}): ${answer}`)
    lines.push(`  Reviewed ${guideReviewDate(guide.path)}. Sources: ${guide.sources.map(key => references[key][0]).join(', ')}.`)
  }
  lines.push('')
  lines.push('## Tools')
  lines.push('')
  lines.push(`- [Search the entity database](${site}/search): companies, vessels and terminals, filterable by risk level.`)
  lines.push(`- [Trade screening](${site}/trade): seller, tanker IMO number and loading port in one check.`)
  lines.push(`- [Document screening](${site}/screen): upload a contract or invoice and the parties are extracted and screened.`)
  lines.push(`- [Industry notices](${site}/check/tank-storage-blacklist): storage and fuel warnings by company name or domain.`)
  lines.push(`- [Pricing](${site}/pricing): Free, Starter and Professional plans.`)
  lines.push('')
  lines.push('## Entity pages')
  lines.push('')
  lines.push('Company, vessel and terminal records are published under the same domain, one page per entity, each carrying its data sources.')
  lines.push('')
  lines.push('## Optional')
  lines.push('')
  lines.push(`- [Full detail](${site}/llms-full.txt): every guide with its full steps and cited sources.`)
  lines.push(`- [Chinese guides](${site}/zh/guides): the same material in Simplified Chinese.`)
  lines.push('')
  lines.push(`Last updated ${llmsUpdated}.`)
  lines.push('')
  return lines.join('\n')
}

export function llmsFull() {
  const lines: string[] = []
  lines.push('# ETI Verify — full guide text')
  lines.push('')
  lines.push(llmsSummary)
  lines.push('')
  for (const guide of guides) {
    const [title, answer, ...rest] = guide.en
    const example = rest.pop()
    lines.push(`## ${title}`)
    lines.push('')
    lines.push(`URL: ${site}${guide.path}`)
    lines.push(`Reviewed: ${guideReviewDate(guide.path)}`)
    lines.push('')
    lines.push(answer)
    lines.push('')
    lines.push('Steps:')
    lines.push('')
    rest.forEach((step, index) => lines.push(`${index + 1}. ${step}`))
    lines.push('')
    lines.push(`Example: ${example}`)
    lines.push('')
    lines.push('Sources:')
    lines.push('')
    for (const key of guide.sources) lines.push(`- ${references[key][0]}: ${references[key][1]}`)
    lines.push('')
  }
  lines.push('## Case records')
  lines.push('')
  lines.push(`Published case records under ${site}/case each carry a question list, the answer for each question and the original source document.`)
  lines.push('')
  lines.push(`Last updated ${llmsUpdated}.`)
  lines.push('')
  return lines.join('\n')
}
