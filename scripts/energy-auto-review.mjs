import { exportReviews } from './lib/energy-review-export.mjs'
import pg from 'pg'
import { auditEvidence, snapshotPins } from './lib/energy-audit-evidence.mjs'
import { autoReview, publishReviewed } from './lib/energy-auto-review.mjs'
import { maxCalls, subscription } from './lib/energy-minimax.mjs'
import { assistanceBatch, auditDrafts } from './lib/energy-semantic-checks.mjs'

async function main([command,dir,arg,...extra]) {
  const arity={pins:1,run:1,report:1,status:1,agent:2,export:2,'publish-reviewed':2}
  if (!Object.hasOwn(arity,command) || !dir || extra.length || arity[command]!==1+Number(arg!==undefined)) {
    throw Error('Use pins|run|status|report CACHE or export CACHE NEW_DIR or agent CACHE MAX_REQUESTS or publish-reviewed CACHE RELEASE_HASH')
  }
  if (command==='pins') return snapshotPins(dir)
  if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL explicitly')
  const snapshot=await auditEvidence(dir)
  const db=new pg.Client({connectionString:process.env.DATABASE_URL})
  await db.connect()
  try {
    if (command==='publish-reviewed') return await publishReviewed(db,snapshot,arg)
    let run
    if (command==='agent' && !snapshot.errors.length) {
      if (!Number.isInteger(Number(arg)) || Number(arg)<1 || Number(arg)>maxCalls) throw Error('invalid_limit')
      const needed=assistanceBatch((await autoReview(db,snapshot)).rows)
      run=needed.size
        ? await auditDrafts(db,subscription(process.env.ETI_MINIMAX_PLAN_KEY,Number(arg)),undefined,needed)
        : {attempts:0,saved:0,remaining:0}
      if (run.stopped || run.invalid) process.exitCode=1
    }
    const {rows,...output}=await autoReview(db,snapshot,{record:['agent','run'].includes(command)})
    if (snapshot.errors.length || rows.some(r=>r.reasons.some(code=>/^(feed_unhealthy|source_unavailable|reference_missing|index_missing|archive_unavailable|unverified_document)/.test(code)))) process.exitCode=1
    if (command==='export') return exportReviews(arg,{...output,rows})
    return {...output,...(run?{run}:{}),...(command==='report'?{rows}:{})}
  } finally { await db.end() }
}

main(process.argv.slice(2)).then(v=>console.log(JSON.stringify(v,null,2))).catch(e=>{
  const allowed=/^(Use pins|Set DATABASE_URL|subscription_key_required|invalid_limit|Another case review|Search or review|Exact release hash|No matching current review)/
  if (e.code==='EEXIST') console.error('Use a new output directory for each export.')
  else console.error(allowed.test(e.message)?e.message:'Case review failed. Check cache, database connection and migration 074.')
  process.exitCode=1
})
