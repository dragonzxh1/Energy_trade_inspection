// Keep the approved citation intact. Only official Rechtspraak detail URLs
// can expose a second format, using the same ECLI as the court feed.
export default function CourtRecordLink({ href, zh = false }: { href: string, zh?: boolean }) {
  const id = /^https:\/\/uitspraken\.rechtspraak\.nl\/details\?id=(ECLI:NL:[A-Z0-9]+:\d{4}:\d+)$/.exec(href)?.[1]
  if (!id) return null
  return <span style={{ display: 'block', marginTop: 4, overflowWrap: 'anywhere' }}>
    <a type="application/xml" hrefLang="nl" href={'https://data.rechtspraak.nl/uitspraken/content?id=' + id}
      target="_blank" rel="noopener noreferrer">
      {zh ? '法院开放数据（XML）' : 'Court open data (XML)'} · {id} ↗
    </a>
  </span>
}
