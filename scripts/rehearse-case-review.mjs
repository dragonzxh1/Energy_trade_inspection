// Local acceptance with no persistent writes. Use a dedicated test database with
// staged content and current search results. Never run against production.
import assert from 'node:assert/strict'
import pg from 'pg'
import { auditEvidence } from './lib/energy-audit-evidence.mjs'
import { autoReview, publishReviewed } from './lib/energy-auto-review.mjs'

const [, ,dir,...extra]=process.argv
if (!dir || extra.length) throw Error('Use node scripts/rehearse-case-review.mjs CACHE')
const url=new URL(process.env.DATABASE_URL)
assert.ok(url.hostname==='127.0.0.1' && /^\/eti_\w*(test|audit)\w*$/.test(url.pathname) && !url.search)
const snapshot=await auditEvidence(dir)
assert.deepEqual(snapshot.errors,[])
const db=new pg.Client({connectionString:url.href})
const tables=['case_events','case_revisions','case_leads','case_register_versions','case_search_runs',
  'case_semantic_checks','case_auto_reviews','seo_content']
const counts=async()=> (await db.query(`SELECT
  (SELECT count(*)::int FROM public.case_revisions WHERE state='published') AS live,
  (SELECT count(*)::int FROM public.case_revisions WHERE state='pending') AS pending,
  (SELECT count(*)::int FROM public.case_auto_reviews) AS checks,
  (SELECT count(*)::int FROM public.seo_content) AS pages`)).rows[0]
await db.connect()
try {
  const before=await counts()
  assert.equal(before.live,0)
  assert.equal(before.pages,0)
  assert.equal(before.pending,snapshot.trusted.size)
  await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ')
  for (const t of tables) {
    await db.query('CREATE TEMP TABLE '+t+' (LIKE public.'+t+' INCLUDING ALL)')
    await db.query('INSERT INTO pg_temp.'+t+' OVERRIDING SYSTEM VALUE SELECT * FROM public.'+t)
    const {rows:[match]}=await db.query('SELECT $1::regclass = $2::regclass AS shadow',[t,'pg_temp.'+t])
    assert.ok(match.shadow)
  }
  await db.query('COMMIT')
  // A serial default inherited from a real table could advance its sequence.
  await db.query('ALTER TABLE pg_temp.seo_content ALTER COLUMN id SET DEFAULT gen_random_uuid()')
  const report=await autoReview(db,snapshot)
  assert.equal(report.summary.recorded,before.pending)
  assert.ok(report.releaseHash && report.summary.eligible)
  const repeated=await autoReview(db,snapshot,{record:true})
  assert.equal(repeated.releaseHash,report.releaseHash)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM pg_temp.case_auto_reviews')).rows[0].n,before.checks)
  assert.equal((await publishReviewed(db,snapshot,report.releaseHash)).published,report.summary.eligible)
  const pages=(await db.query(`SELECT e.event_key,r.payload->'item' AS item,c.*
    FROM pg_temp.case_events e JOIN pg_temp.case_revisions r USING(event_key)
    JOIN pg_temp.seo_content c ON c.id=e.page_id AND c.source_file_hash=r.digest
    WHERE r.state='published'`)).rows
  assert.deepEqual(pages.map(p=>p.event_key).sort(),report.rows.filter(r=>r.eligible).map(r=>r.event).sort())
  let facts=0,answers=0
  for (const p of pages) {
    const i=p.item
    assert.ok(p.published && !p.internal_only && p.review_status==='published')
    assert.equal(p.slug,i.path)
    assert.equal(p.narrative,i.summary)
    assert.deepEqual(p.source_urls,i.sources.map(s=>s.url))
    assert.equal(p.verified_facts.length,i.facts.length)
    assert.equal(p.faq.length,i.questions.length)
    for(const [n,f] of i.facts.entries()) {
      const actual=p.verified_facts[n]
      assert.equal(actual.fact,f.fact)
      assert.equal(actual.locator,f.locator)
      assert.equal(p.source_urls[actual.source_index],i.sources.find(s=>s.id===f.ref).url)
      facts++
    }
    for (const [n,q] of i.questions.entries()) {
      const a=p.faq[n]
      assert.equal(a.question,q.question)
      assert.equal(a.answer,q.answer)
      assert.deepEqual([a.fact_index,...a.support_indexes||[]].map(k=>i.facts[k].id),[q.evidence,...q.support||[]])
      answers++
    }
  }
  await assert.rejects(publishReviewed(db,snapshot,report.releaseHash),/No matching/)
  const after=await counts()
  assert.deepEqual(after,before)
  console.log(JSON.stringify({temporaryPages:pages.length,facts,answers,excluded:before.pending-pages.length,
    duplicateCheck:'passed',duplicateRelease:'rejected',before,after},null,2))
} finally { await db.end() }
