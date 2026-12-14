import { publisher } from './energy-sources.mjs'

const tier=['source_changed','docket_conflict','same_order','same_imo','name_in_title','new_document','unmatched_vessel']
const normalDocket=d=>d.replace(/-0+(\d)/,'-$1')
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const add=(map,key,value)=>{
  if(!map.has(key))map.set(key,new Set())
  map.get(key).add(value)
}

// A possible relationship is a review lead only. It cannot assert common ownership,
// a vacatur, a change in legal status or a new independent case.
export function reviewInbox({revisions,unlinked,registerCandidates}) {
  const orders=new Map(),dockets=new Map(),hulls=new Map(),names=new Map(),entries=[]
  for (const rev of revisions) {
    const {item}=rev.payload
    if(rev.source_changed)entries.push({
      reason:'source_changed',state:rev.state,revision:rev.digest,events:[item.event],title:item.title
    })
    for (const source of item.sources) {
      if(source.key)add(hulls,source.key,item.event)
      if(publisher(source.url)==='US Department of Energy') {
        const id=source.id.match(/^doe-(\d{4})(?:-[a-z])?$/)?.[1]
        if(id) {
          add(orders,id,item.event)
          if(source.docket)add(dockets,id,normalDocket(source.docket))
          if(source.replacement) {
            add(orders,source.replacement.number,item.event)
            add(dockets,source.replacement.number,normalDocket(source.replacement.docket))
          }
        }
      }
    }
    if(item.stage!=='Ship specification')for(const name of item.entities) {
      const label=normalize(name)
      if(label.length>=7 && label.includes(' '))add(names,label,item.event)
    }
  }
  for(const row of unlinked) {
    const events=new Set()
    const agency=publisher(row.url)
    let conflict=false
    if(agency==='US Department of Energy') {
      const [,orderField='',docketField='']=row.title.split(' · ')
      const incoming=new Set((docketField.toUpperCase().match(/\b\d{1,2}-\d{1,3}-(?:NG|LNG|CNG)\b/g)||[]).map(normalDocket))
      for (const [,number] of orderField.matchAll(/\b(\d{4})(?:-[A-Z]+)?\b/gi)) {
        if(!orders.has(number))continue
        const known=dockets.get(number)
        // Legacy revisions may lack a docket. Require review rather than inferring a match.
        if(known?.size!==1 || !incoming.has([...known][0]))conflict=true
        for(const event of orders.get(number))events.add(event)
      }
    }
    const order=events.size>0
    if(!order) {
      const title=' '+normalize(row.title)+' '
      for(const [name,related] of names)if(title.includes(' '+name+' ')) {
        for(const event of related)events.add(event)
      }
    }
    entries.push({...row,agency,reason:conflict?'docket_conflict':order?'same_order':events.size?'name_in_title':'new_document',
      events:[...events].sort()})
  }
  for(const row of registerCandidates) {
    const related=hulls.get(row.key)
    entries.push({...row,agency:publisher(row.url),reason:related?'same_imo':'unmatched_vessel',
      events:related?[...related].sort():[]})
  }
  entries.sort((a,b)=>tier.indexOf(a.reason)-tier.indexOf(b.reason) ||
    (b.source_date||'').localeCompare(a.source_date||'') || a.title.localeCompare(b.title,'en'))
  const counts=Object.fromEntries(tier.map(k=>[k,entries.filter(e=>e.reason===k).length]))
  return {counts,entries}
}

// Read the two pre-existing ETI industry lists separately. An imported warning
// can concern an impersonator. It is never a government designation or a case.
export async function industryReview(db) {
  const sources=['storagespoofing','fuelscamalert']
  const {rows}=await db.query(`
    WITH history AS (
      SELECT DISTINCT ON (source) source,status AS last_result,
        min(synced_at) FILTER (WHERE status='success') OVER (PARTITION BY source) AS baseline,
        max(synced_at) FILTER (WHERE status='success') OVER (PARTITION BY source) AS last_success
      FROM fraud_sync_log WHERE source=ANY($1) ORDER BY source,synced_at DESC,id DESC
    ), current_list AS (
      SELECT a.source, count(*)::int AS warnings, count(DISTINCT a.suspicious_domain)::int AS domains,
        count(*) FILTER (WHERE first_observed_at>h.baseline AND first_observed_at>=now()-interval '7 days')::int AS recent
      FROM fraud_alerts a LEFT JOIN history h USING(source)
      WHERE a.source=ANY($1) AND a.list_type='blacklist' GROUP BY a.source
    ), changes AS (
      SELECT w.source,count(*)::int AS removals FROM fraud_alert_withdrawals w JOIN history h USING(source)
      WHERE previous_record->>'list_type'='blacklist' AND removed_at>h.baseline AND removed_at>=now()-interval '7 days'
      GROUP BY w.source
    )
    SELECT source,baseline,last_success,
      CASE WHEN last_result='error' THEN 'failed' WHEN last_success IS NULL THEN 'never'
        WHEN last_success<now()-interval '36 hours' THEN 'overdue' ELSE 'ok' END AS health,
      coalesce(warnings,0) AS warnings,coalesce(domains,0) AS domains,
      coalesce(recent,0) AS first_seen_after_baseline_7d,coalesce(removals,0) AS withdrawals_7d
    FROM unnest($1::text[]) AS src(source) LEFT JOIN history USING(source)
    LEFT JOIN current_list USING(source) LEFT JOIN changes USING(source) ORDER BY source`,[sources])
  return rows
}
