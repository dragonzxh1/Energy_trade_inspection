import { readFile } from 'node:fs/promises'
import { digest, validateCases } from './energy-sources.mjs'
import { checkUnits, groupSize, model, prepareCase } from './energy-minimax.mjs'
import { queue, transact, currentSource } from './energy-review.mjs'

export async function editorial() {
  const input=await readFile(new URL('../../data/energy-cases.json',import.meta.url),'utf8')
  return validateCases(JSON.parse(input))
}

export function validateReceipt(row,packet) {
  if (!row || row.input_hash!==packet.hash || row.model!==model) return
  try { return checkUnits(row.checks,packet.ids) } catch { return }
}

export async function readChecks(db) {
  const {rows}=await db.query(`SELECT a.* FROM case_semantic_checks a
    JOIN case_revisions r USING(event_key,digest) WHERE r.state IN ('pending','published')`)
  return new Map(rows.map(r=>[r.digest+'/'+r.input_hash,r]))
}


// Spend subscription quota only on current public-source drafts for which this
// is the single outstanding check. Never send blocked cases for convenience.
export function assistanceBatch(rows) {
  return new Set(rows.filter(r=>r.state==='pending' && r.kind==='editorial' && r.result==='incomplete' &&
    !r.releaseBlocks.length && r.reasons.length===1 && r.reasons[0]==='semantic_pending').map(r=>r.revision))
}

// One bounded, resumable subscription run. Read only curated case summaries from the
// checkout. A database edit, private upload or new search hit must never become a prompt.
export async function auditDrafts(db,agent,progress=()=>{},only) {
  const lock=await db.query('SELECT pg_try_advisory_lock(402674) AS ok')
  if (!lock.rows[0].ok) throw Error('Another case review is running')
  try {
    const items=await editorial()
    const {revisions}=await transact(db,()=>queue(db))
    const receipts=await readChecks(db)
    const byKey=new Map(items.map(item=>[item.event,item]))
    const pending=[]
    let reused=0, saved=0, skipped=0, invalid=0, flagged=0, stopped
    for (const row of revisions) {
      const trusted=byKey.get(row.event_key)
      if (!trusted || only && (!only.has(row.digest) || row.state!=='pending')) continue
      if (row.source_changed || row.digest!==digest(row.payload) || digest(row.payload.item)!==digest(trusted)) {
        skipped++
        continue
      }
      let packet
      try { packet=prepareCase(trusted) } catch { skipped++; continue }
      if (validateReceipt(receipts.get(row.digest+'/'+packet.hash),packet)) { reused++; continue }
      pending.push({row,packet,guide:trusted.questions.some(q=>q.guide)})
    }
    pending.sort((a,b)=>Number(b.guide)-Number(a.guide) || a.row.event_key.localeCompare(b.row.event_key,'en'))
    let consecutive=0,width=groupSize
    const failures=[]
    for (let n=0;n<pending.length;) {
      const batch=pending.slice(n,n+width)
      let results
      try {
        results=await agent.audit(batch.map(r=>r.packet))
        if (results?.length!==batch.length) throw Error('incomplete_response')
        for (const [j,{packet}] of batch.entries()) {
          const out=results[j]
          if (out?.hash!==packet.hash || out.model!==model) throw Error('incomplete_response')
          checkUnits(out.checks,packet.ids)
        }
      } catch (e) {
        if (e.message==='incomplete_response' || e.message==='control_failed') {
          failures.push(e.detail||e.message)
          if (e.message==='incomplete_response' && batch.length>1 && ++consecutive<2) {
            width=Math.ceil(batch.length/2)
            continue
          }
          invalid+=batch.length
        }
        stopped=['quota_budget','quota_reserve','quota_unverified','run_limit','incomplete_response','control_failed',
          'provider_unavailable','rate_limited','invalid_response'].includes(e.message) ? e.message:'provider_error'
        break
      }
      consecutive=0
      n+=batch.length
      for (const [j,{row,packet}] of batch.entries()) {
        const out=results[j]
        const stored=await transact(db,async()=>{
          const {rows:[r]}=await db.query(`SELECT * FROM case_revisions
            WHERE event_key=$1 AND digest=$2 AND state IN ('pending','published') FOR UPDATE`,[row.event_key,row.digest])
          if (!r || only && r.state!=='pending' || digest(r.payload)!==row.digest || !(await currentSource(db,r.payload))) return false
          await db.query(`INSERT INTO case_semantic_checks(event_key,digest,input_hash,model,checks)
            VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[row.event_key,row.digest,packet.hash,model,JSON.stringify(out.checks)])
          return true
        })
        if (!stored) { skipped++; continue }
        saved++
        const problems=out.checks.filter(([,code])=>code!=='ok')
        if (problems.length) flagged++
        progress({event:row.event_key,problems,saved})
      }
    }
    return {reused,saved,skipped,flagged,invalid,remaining:pending.length-saved,attempts:agent.attempts,failures,stopped}
  } finally {
    await db.query('SELECT pg_advisory_unlock(402674)')
  }
}
