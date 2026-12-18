import { db } from './db'
import { catalogPath, storageCases } from '@/lib/verification'
import { publishedWhere } from './fraud-check'
import { site } from '@/lib/public-site'
import { guides, guideReviewDate } from '@/lib/guides'
import { INTELLIGENCE_COMMODITIES, INTELLIGENCE_CONTENT_TYPES } from '@/lib/intelligence'

const size = 10000
const entities = (type: string, key: 'slug' | 'imo' | 'id', condition: string) => ({
  sql: `SELECT ${key} AS key, max(updated_at) AS modified FROM public_entities
    WHERE entity_type = '${type}' AND trim(name) <> '' AND ${condition} GROUP BY ${key}`,
  args: [] as string[][],
})
// All SQL fragments are fixed here. The requested filename never enters SQL.
const sections = {
  company: entities('company', 'slug', "slug ~ '^[A-Za-z0-9_-]+$' AND length(slug) <= 255"),
  vessel: entities('vessel', 'imo', "imo ~ '^[0-9]{7}$'"),
  terminal: entities('terminal', 'id', "id ~ '^[A-Za-z0-9_-]+$'"),
  case: {
    sql: `SELECT slug AS key, updated_at AS modified FROM seo_content
      WHERE published AND NOT internal_only AND content_type = 'case_study' AND slug <> ''`,
    args: [] as string[][],
  },
  intelligence: {
    sql: `SELECT commodity || '/' || slug AS key, updated_at AS modified FROM seo_content
      WHERE published AND NOT internal_only AND content_type = ANY($1) AND commodity = ANY($2) AND slug <> ''`,
    args: [[...INTELLIGENCE_CONTENT_TYPES], INTELLIGENCE_COMMODITIES.map(c => c.slug)],
  },
}

interface Entry { path: string, modified?: string | Date, guide?: string }
function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
}
function xml(entries: Entry[], index = false) {
  const root = index ? 'sitemapindex' : 'urlset'
  const tag = index ? 'sitemap' : 'url'
  const xhtml = entries.some(entry => entry.guide) ? ' xmlns:xhtml="http://www.w3.org/1999/xhtml"' : ''
  const body = entries.map(({ path, modified, guide }) => {
    const loc = escapeXml(site + path)
    const versions = guide ? ['en', 'zh-Hans', 'x-default'].map(lang => {
      const href = escapeXml(site + (lang === 'zh-Hans' ? '/zh' : '') + guide)
      return `<xhtml:link rel="alternate" hreflang="${lang}" href="${href}"/>`
    }).join('') : ''
    const date = modified ? '<lastmod>' + new Date(modified).toISOString() + '</lastmod>' : ''
    return `<${tag}><loc>${loc}</loc>${date}${versions}</${tag}>`
  }).join('\n')
  return new Response(`<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${xhtml}>\n${body}\n</${root}>`, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=300' },
  })
}

export async function sitemapIndex() {
  const parts = [{ path: '/sitemaps/pages.xml' }]
  for (const [section, { sql, args }] of Object.entries(sections)) {
    const { rows } = await db.query(`SELECT count(*) AS n FROM (${sql}) AS eligible`, args)
    for (let i = 0; i * size < Number(rows[0].n); i++) {
      parts.push({ path: `/sitemaps/${section}-${i + 1}.xml` })
    }
  }
  return xml(parts, true)
}

export async function sitemapPart(file: string) {
  if (file === 'pages.xml') {
    const pages: Entry[] = ['/', '/pricing', '/search'].map(path => ({ path }))
    for (const path of ['/about', '/contact', '/terms', '/privacy']) {
      pages.push({ path, modified: '2026-12-18', guide: path })
      pages.push({ path: '/zh' + path, modified: '2026-12-18', guide: path })
    }
    for (const guide of ['/guides', ...guides.map(item => item.path)]) {
      for (const prefix of ['', '/zh']) pages.push({ path: prefix + guide, modified: guideReviewDate(guide), guide })
    }
    // An unavailable industry source must not remove unrelated sitemap pages.
    const { rows: examples } = await db.query<{host: string, updated: Date}>(`
      SELECT suspicious_domain AS host,max(synced_at) AS updated FROM fraud_alerts
      WHERE ${publishedWhere} AND source='storagespoofing' AND list_type='blacklist'
        AND suspicious_domain=ANY($1::text[]) GROUP BY suspicious_domain ORDER BY host`,[storageCases.map(c=>c.warning)])
      .catch(() => ({ rows: [] }))
    for (const prefix of ['', '/zh']) {
      for (const kind of ['storage','directory','fuel'] as const) {
        const path = catalogPath(kind)
        pages.push({ path: prefix + path, guide: path })
      }
      for (const row of examples) {
        const path = catalogPath('storage') + '/' + row.host
        pages.push({ path: prefix + path, modified: row.updated, guide: path })
      }
    }
    const cases = sections.case
    if ((await db.query(cases.sql + ' LIMIT 1')).rowCount) pages.push({ path: '/case' })
    const news = sections.intelligence
    const { rows } = await db.query(`SELECT DISTINCT split_part(key,'/',1) AS commodity FROM (${news.sql}) AS news`, news.args)
    if (rows.length) pages.push({ path: '/intelligence' })
    for (const row of rows) pages.push({ path: '/intelligence/' + row.commodity })
    return xml(pages)
  }
  const match = /^([a-z]+)-([1-9][0-9]{0,4})\.xml$/.exec(file)
  if (!match || !Object.hasOwn(sections, match[1])) return new Response(null, { status: 404 })
  const [, section, page] = match
  const { sql, args } = sections[section as keyof typeof sections]
  const { rows } = await db.query<{ key: string, modified: Date }>(
    sql + ` ORDER BY key LIMIT ${size} OFFSET $${args.length + 1}`, [...args, (Number(page) - 1) * size])
  if (!rows.length) return new Response(null, { status: 404 })
  return xml(rows.map(({ key, modified }) => ({
    path: '/' + section + '/' + key.split('/').map(encodeURIComponent).join('/'), modified,
  })))
}
