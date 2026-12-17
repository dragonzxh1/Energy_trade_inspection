import { score, discoveryHeaders } from './energy-geo-results.mjs'
import { csv } from './energy-csv.mjs'
import { digest, validDate } from './energy-sources.mjs'
import { sourceUrl } from './geo-providers.mjs'

const check = (condition, message) => { if (!condition) throw Error(message) }
const pilot = ['D01','D02','D03','D12']
export function plan(discovery, testDigest, platforms, full = false) {
  const rows = []
  for (const name of platforms) {
    const [provider, model] = name.split(':')
    check(/^(openai|gemini|perplexity|manual):[a-zA-Z0-9._-]{1,80}$/.test(name), 'Expected provider:model')
    for (const p of discovery.filter(t => full || pilot.includes(t.id))) {
      for (const language of ['zh','en']) {
        rows.push({provider,model,id:p.id,language,question:p[language],testDigest})
      }
    }
  }
  check(rows.length && new Set(platforms).size === platforms.length, 'Missing or duplicate provider')
  return rows
}

export const rowKey = r => [r.provider,r.model,r.id,r.language].join('/')
export const reviewTemplate = () => ({
  complete:false, mentioned:null, recommended:null, wrong:null, verifiedUrl:'', note:'',
})

export function summarize(round, jobs, entries, discovery) {
  const groups = new Map()
  const allowed = new Map(jobs.map(j => [rowKey(j),j]))
  const results = new Map()
  for (const record of entries) {
    const key = rowKey(record.job)
    const expected = allowed.get(key)
    check(expected && digest(expected) === digest(record.job) && !results.has(key), 'Unexpected or repeated observation ' + key)
    check(validDate(record.date) && ['on','off','unknown','error'].includes(record.search), 'Invalid observation ' + key)
    results.set(key,record)
  }
  for (const job of jobs) {
    const {provider,model,id,language} = job
    const label = [provider,model,language].join('/')
    if (!groups.has(label)) groups.set(label,{
      platform:label, scheduled:0, attempts:0, errors:0, unknown:0, offline:0, pending:0,
      mentions:0, citedDomains:{}, observedETILinks:[], verifiedIds:[], rows:[], ids:[],dates:new Set(),
    })
    const g = groups.get(label)
    g.scheduled++
    g.ids.push(id)
    const item = results.get(rowKey(job))
    if (!item) continue
    g.attempts++
    g.dates.add(item.date)
    if (item.search !== 'on') {
      g[{error:'errors', unknown:'unknown',off:'offline'}[item.search]]++
      continue
    }
    check(Array.isArray(item.citations), 'Missing source list ' + id)
    const links = item.citations.map(sourceUrl)
    const hosts = new Set(links.map(s => new URL(s).host.replace(/^www\./,'')))
    if (hosts.has('etiverify.com')) g.observedETILinks.push(id)
    if (item.partial === true) { g.pending++; continue }
    check(typeof item.answer === 'string' && item.answer.trim(), 'Missing answer ' + id)
    const r = item.review
    if (item.partial !== false || r?.complete !== true) { g.pending++; continue }
    const target = discovery.find(p => p.id === id)
    const tool = target.intent === 'tool'
    check([r.mentioned,r.wrong,...(tool ? [r.recommended] : [])].every(v => typeof v === 'boolean'), 'Review flags missing ' + id)
    check(tool || r.recommended == null, 'Only tool questions measure recommendations')
    const verified = r.verifiedUrl ? sourceUrl(r.verifiedUrl) : ''
    check(!verified || links.includes(verified), 'URL must be cited in answer')
    const yesNo = v => v ? 'yes' : 'no'
    g.rows.push([job.testDigest,id,language,round,provider+'/'+model,item.date,'on',links.join(' '),
      yesNo(r.mentioned),verified,yesNo(r.wrong),r.note,tool ? yesNo(r.recommended) : ''])
    if (verified) g.verifiedIds.push(id)
    if (r.mentioned) g.mentions++
    for (const host of hosts) {
      g.citedDomains[host] = (Object.hasOwn(g.citedDomains,host) ? g.citedDomains[host] : 0) + 1
    }
  }
  return [...groups.values()].map(({rows,ids,dates,...g}) => {
    const targets = discovery.filter(p => ids.includes(p.id))
    const result = rows.length ? score(csv([discoveryHeaders,...rows]),targets,jobs[0].testDigest)[0] : null
    const reviewed = result?.completed ?? 0
    return {...g, dates:[...dates].sort(), unattempted:g.scheduled-g.attempts, reviewed,
      reviewedIds:rows.map(r => r[1]), mentionRate:reviewed ? g.mentions/reviewed : null,
      toolQuestions:result?.toolQuestions ?? 0, recommended:result?.recommended ?? 0,
      wrong:result?.wrongAttribution ?? 0, unverifiedETI:result?.unverifiedETI ?? 0,
      citationRate:result?.effectiveCitationRate ?? null,
      targetRate:result?.expectedGuideRate ?? null, recommendationRate:result?.recommendationRate ?? null}
  })
}

// Compare only observations with the same public question, language, platform and evidence key.
export function compare(current, previous) {
  check(current.testDigest === previous.testDigest && current.round !== previous.round,'Different benchmarks or identical round')
  return current.groups.map(g => {
    const before = previous.groups.find(b => b.platform === g.platform)
    const paired = g.reviewedIds.filter(id => before?.reviewedIds.includes(id))
    const now = id => g.verifiedIds.includes(id)
    const then = id => before.verifiedIds.includes(id)
    return {platform:g.platform, paired:paired.length,
      gained:paired.filter(id => now(id) && !then(id)),
      lost:paired.filter(id => !now(id) && then(id)),
      retained:paired.filter(id => now(id) && then(id))}
  })
}
