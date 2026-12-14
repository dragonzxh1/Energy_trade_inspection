import { digest } from './energy-sources.mjs'
import { reviewInbox } from './energy-inbox.mjs'
import { assess, policy } from './energy-review-rules.mjs'
import { queue, decide, transact } from './energy-review.mjs'
import { feedHealth, searchStatus, watchFeeds } from './energy-watch.mjs'
import { readChecks } from './energy-semantic-checks.mjs'

export function summaries(rows) {
  const tally=values=>Object.fromEntries([...Map.groupBy(values,x=>x)].map(([name,v])=>[name,v.length]))
  return {total:rows.length,states:tally(rows.map(r=>r.state)),results:tally(rows.map(r=>r.result)),
    recorded:rows.filter(r=>r.recorded).length,eligible:rows.filter(r=>r.eligible).length,
    semantic:rows.filter(r=>r.modelUnits>0).length,independent:rows.filter(r=>r.reading).length,
    modelFlagged:rows.filter(r=>r.modelFlags.length>0).length,
    reasons:tally(rows.flatMap(r=>[...new Set(r.reasons.map(k=>k.split('/')[0]))])),
    releaseBlocks:tally(rows.flatMap(r=>r.releaseBlocks))}
}

async function inspect(db,snapshot,record) {
  const q=await queue(db)
  const alerts=new Map()
  for (const alert of reviewInbox(q).entries) for (const event of alert.events) {
    if (!alerts.has(event)) alerts.set(event,[])
    alerts.get(event).push({reason:alert.reason,fingerprint:alert.fingerprint||null})
  }
  const health=feedHealth(await searchStatus(db),watchFeeds([]).map(f=>f.name))
  const state={...snapshot,alerts,health,semantic:await readChecks(db)}
  const rows=q.revisions.map(row=>assess(row,state))
  if (record) {
    await db.query(`INSERT INTO case_auto_reviews(event_key,digest,policy,context_hash,result,reasons,release_blocks)
      SELECT event,revision,$2,context,result,reasons,"releaseBlocks"
      FROM jsonb_to_recordset($1::jsonb) AS x(event text,revision text,context text,result text,reasons text[],"releaseBlocks" text[])
      ON CONFLICT(event_key,digest,policy,context_hash) DO UPDATE SET checked_at=clock_timestamp()`,
      [JSON.stringify(rows),policy])
  }
  const {rows:last}=await db.query(`SELECT DISTINCT ON (event_key,digest) *,checked_at BETWEEN now()-interval '36 hours' AND clock_timestamp() AS fresh
    FROM case_auto_reviews ORDER BY event_key,digest,checked_at DESC`)
  const saved=new Map(last.map(r=>[r.digest,r]))
  for (const r of rows) {
    const prior=saved.get(r.revision)
    r.checkedAt=prior?.checked_at??null
    r.recorded=Boolean(prior?.fresh && prior.context_hash===r.context && prior.policy===policy &&
      prior.result===r.result && digest(prior.reasons)===digest(r.reasons) && digest(prior.release_blocks)===digest(r.releaseBlocks))
    r.eligible=!snapshot.errors.length && r.recorded && r.state==='pending' && r.result==='passed' && !r.releaseBlocks.length
  }
  const candidates=rows.filter(r=>r.eligible)
  const releaseHash=candidates.length?digest(candidates.map(r=>[r.event,r.revision,r.context])):null
  return {policy,summary:summaries(rows),byKind:Object.fromEntries([...Map.groupBy(rows,r=>r.kind)].map(([k,v])=>[k,summaries(v)])),
    errors:snapshot.errors,releaseHash,rows}
}

export async function autoReview(db,snapshot,{record=false}={}) {
  return transact(db,()=>inspect(db,snapshot,record))
}

// Explicit distribution action. The model, review job and scheduler have no path here.
// Recompute the eligible set under the same lock as staging and withdrawal, then apply all or none.
export async function publishReviewed(db,snapshot,expected) {
  if (!/^[a-f0-9]{64}$/.test(expected)) throw Error('Exact release hash required')
  return transact(db,async()=>{
    // Daily search and the optional assistant use session locks across several
    // commits. Do not pick a release from the middle of either operation.
    for (const id of [402673,402674]) {
      const {rows:[lock]}=await db.query('SELECT pg_try_advisory_xact_lock($1) AS ok',[id])
      if (!lock.ok) throw Error('Search or review still running')
    }
    const checked=await inspect(db,snapshot,false)
    if (checked.errors.length || checked.releaseHash!==expected) throw Error('No matching current review batch')
    const candidates=checked.rows.filter(r=>r.eligible)
    for (const row of candidates) {
      await decide(db,'publish',row.event,row.revision,policy,'Automated checks '+row.context+' in release '+expected)
    }
    return {published:candidates.length,releaseHash:expected}
  })
}
