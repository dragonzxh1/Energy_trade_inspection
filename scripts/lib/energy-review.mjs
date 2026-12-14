import { digest, publisher, validateCases } from './energy-sources.mjs'

export async function transact(db, work) {
  await db.query('BEGIN')
  try {
    await db.query("SELECT pg_advisory_xact_lock(402672)")
    const result = await work()
    await db.query('COMMIT')
    return result
  } catch (error) {
    await db.query('ROLLBACK')
    throw error
  }
}

export async function observe(db, leads) {
  let added = 0, changed = 0
  for (const l of leads) {
    const prev = await db.query('SELECT fingerprint FROM case_leads WHERE url=$1 ORDER BY last_seen DESC LIMIT 1', [l.url])
    if (!prev.rowCount) added++
    else if (prev.rows[0].fingerprint !== l.fingerprint) changed++
    await db.query(`INSERT INTO case_leads(url,fingerprint,title,source_date,last_seen)
      SELECT $1,$2,$3,$4,GREATEST(clock_timestamp(),max(last_seen)+interval '1 microsecond')
      FROM case_leads WHERE url=$1
      ON CONFLICT(url,fingerprint) DO UPDATE SET last_seen=EXCLUDED.last_seen`, [l.url,l.fingerprint,l.title,l.date])
  }
  return { seen: leads.length, added, changed }
}

async function snapshots(db, item) {
  const keys = item.sources.filter(s=>s.key).map(s=>({url:s.url,record_key:s.key}))
  if (keys.length) {
    const { rows } = await db.query(`SELECT DISTINCT ON (v.url,v.record_key) v.url,v.record_key AS key,v.fingerprint
        FROM case_register_versions v JOIN jsonb_to_recordset($1::jsonb) AS s(url text,record_key text)
          USING (url,record_key) ORDER BY v.url,v.record_key,v.last_seen DESC`, [JSON.stringify(keys)])
    if (keys.length === item.sources.length) return rows
    return [...rows, ...await snapshots(db,{sources:item.sources.filter(s=>!s.key)})]
  }
  const { rows } = await db.query(`SELECT DISTINCT ON (url) url,fingerprint FROM case_leads
    WHERE url=ANY($1) ORDER BY url,last_seen DESC`, [item.sources.map(s => s.url)])
  return rows
}

export async function stage(db, items) {
  const result = []
  for (const item of validateCases(items)) {
    const payload = { item, observations: await snapshots(db, item) }
    const hash = digest(payload)
    await db.query('INSERT INTO case_events(event_key,slug) VALUES($1,$2) ON CONFLICT(event_key) DO NOTHING', [item.event,item.path])
    const {rows:[event]} = await db.query('SELECT * FROM case_events WHERE event_key=$1 FOR UPDATE', [item.event])
    if (event.slug !== item.path) throw new Error('Event slug is immutable')
    const conflicts = await db.query('SELECT id FROM seo_content WHERE slug=$1 AND id IS DISTINCT FROM $2', [item.path,event.page_id])
    if (conflicts.rowCount) throw new Error('Existing page owns slug ' + item.path)
    const inserted = await db.query('SELECT state,decided_at FROM case_revisions WHERE event_key=$1 AND digest=$2', [item.event,hash])
    const previous=inserted.rows[0]
    // An unreviewed draft can reappear after a source correction. Never undo an editorial decision.
    const resume=previous?.state==='superseded' && !previous.decided_at
    if (!previous || resume) {
      await db.query("UPDATE case_revisions SET state='superseded' WHERE event_key=$1 AND state='pending'", [item.event])
      if (resume) await db.query("UPDATE case_revisions SET state='pending' WHERE event_key=$1 AND digest=$2", [item.event,hash])
      else await db.query('INSERT INTO case_revisions(event_key,digest,payload) VALUES($1,$2,$3)', [item.event,hash,payload])
    }
    result.push({ event:item.event, digest:hash, state:resume?'pending':previous?.state ?? 'pending' })
  }
  return result
}

// Compare by stable event + reviewed revision. Never update an unrelated legacy slug.
export async function decide(db, action, key, hash, reviewer, note) {
  if (!['publish','reject','withdraw'].includes(action) || !reviewer?.trim() || !note?.trim()) throw new Error('Reviewer and rationale required')
  const {rows:[rev]} = await db.query(`SELECT r.*,e.slug,e.page_id FROM case_events e JOIN case_revisions r USING(event_key)
    WHERE event_key=$1 AND digest=$2 FOR UPDATE`, [key,hash])
  if (!rev || rev.state !== (action === 'withdraw' ? 'published' : 'pending') || digest(rev.payload) !== hash) throw new Error('Revision is stale or not actionable')
  const {item} = rev.payload
  if (item.event !== key || item.path !== rev.slug) throw new Error('Wrong event')
  if (action === 'withdraw') {
    const result = await db.query(`UPDATE seo_content SET published=false,internal_only=true,review_status='rejected',updated_at=now()
      WHERE id=$1 AND slug=$2 AND content_type='case_study' AND source_file_hash=$3`, [rev.page_id,rev.slug,hash])
    if (!result.rowCount) throw new Error('Page changed')
    await db.query(`UPDATE case_revisions SET state='withdrawn',withdrawn_at=now(),withdrawn_by=$3,withdrawal_note=$4
      WHERE event_key=$1 AND digest=$2`, [key,hash,reviewer,note])
    return
  }
  if (action === 'publish') {
    validateCases([item])
    if (pinnedMismatch(item,rev.payload.observations)) throw Error('Register entry missing or changed, verify evidence before publication')
    if (digest(await snapshots(db,item)) !== digest(rev.payload.observations)) throw new Error('Source changed, restage and review')
    const facts = item.facts.map(({fact,ref,locator}) => {
      const source_index = item.sources.findIndex(s => s.id === ref)
      const source = item.sources[source_index]
      return {fact, source_index, locator, publisher:publisher(source.url), source_date:source.date}
    })
    const questions = item.questions.map(({question,answer,evidence,support,guide}) => ({
      question, answer, fact_index:item.facts.findIndex(f=>f.id===evidence),
      ...(guide ? {guide} : {}),
      ...(support?.length ? {support_indexes:support.map(id=>item.facts.findIndex(f=>f.id===id))} : {}),
    }))
    const latest = item.sources.map(s => s.date).sort().at(-1)
    const fields = {
      content_type:'case_study', title:item.title, year:Number((item.occurred||latest).slice(0,4)),
      source_urls:item.sources.map(s => s.url), verified_facts:JSON.stringify(facts),
      source_published_at:latest, source_file_hash:hash, source_level:'official', source_kind:'official',
      risk_types:item.tags, entities:item.entities, region:item.region, industry_focus:item.product,
      content_subtype:item.stage, narrative:item.summary, meta_description:item.summary,
      faq:JSON.stringify(questions), why_it_matters:item.check, published:true, internal_only:false, review_status:'published',
      distribution_status:'manual_only',
    }
    const columns = Object.keys(fields)
    const params = columns.map((_,i) => '$'+(i+1))
    const values = Object.values(fields)
    if (!rev.page_id) {
      const page = await db.query(`INSERT INTO seo_content (${columns},slug) VALUES (${params},$${values.length+1}) RETURNING id`, [...values,item.path])
      await db.query('UPDATE case_events SET page_id=$2 WHERE event_key=$1', [key,page.rows[0].id])
    } else {
      const assignments = columns.map((column,i) => column+'='+params[i])
      const page = await db.query(`UPDATE seo_content SET ${assignments},updated_at=now()
        WHERE id=$${values.length+1} AND slug=$${values.length+2} AND content_type='case_study'
        AND source_file_hash IN (SELECT digest FROM case_revisions WHERE event_key=$${values.length+3} AND state IN ('published','withdrawn'))`,
        [...values,rev.page_id,item.path,key])
      if (!page.rowCount) throw new Error('Page ownership changed')
    }
    await db.query("UPDATE case_revisions SET state='superseded' WHERE event_key=$1 AND state='published'", [key])
  }
  await db.query(`UPDATE case_revisions SET state=$5,decided_at=now(),reviewer=$3,decision_note=$4
    WHERE event_key=$1 AND digest=$2`, [key,hash,reviewer,note,action==='publish'?'published':'rejected'])
}

function pinnedMismatch(item, records) {
  return item.sources.some(s=>s.key && !records.some(r=>s.url===r.url && s.key===r.key && s.fingerprint===r.fingerprint))
}

export async function currentSource(db,{item,observations}) {
  return !pinnedMismatch(item,observations) && digest(await snapshots(db,item))===digest(observations)
}

export async function queue(db) {
  const revisions = await db.query(`SELECT event_key,digest,state,payload
    FROM case_revisions WHERE state IN ('pending','published') ORDER BY event_key,state`)
  const pages = await db.query(`SELECT slug,source_urls FROM seo_content WHERE content_type='case_study'`)
  const byUrl=new Map()
  for (const {slug,source_urls} of pages.rows) {
    for (const url of source_urls||[]) {
      if (!byUrl.has(url)) byUrl.set(url,[])
      byUrl.get(url).push(slug)
    }
  }
  const linked = new Map()
  for (const rev of revisions.rows) {
    const {item}=rev.payload
    const related=new Set()
    for (const s of item.sources) {
      if (!linked.has(s.url)) linked.set(s.url,new Set())
      linked.get(s.url).add(s.key||'')
      for (const slug of byUrl.get(s.url)||[]) {
        // Many vessels share one register URL. Requiring a matching IMO avoids hundreds of unrelated alerts.
        if (slug!==item.path && (!s.key || slug.split('-').includes(s.key))) related.add(slug)
      }
    }
    rev.check_related_pages=[...related].sort()
    rev.source_changed=!(await currentSource(db,rev.payload))
  }
  const docs = await db.query(`SELECT DISTINCT ON(url) url,title,source_date::text,fingerprint
    FROM case_leads ORDER BY url,last_seen DESC`)
  const records = await db.query(`SELECT DISTINCT ON(url,record_key) url,record_key AS key,title,
    source_date::text,fingerprint,present FROM case_register_versions ORDER BY url,record_key,last_seen DESC`)
  const unlinked = docs.rows.filter(r=>!linked.get(r.url)?.has(''))
  const registerCandidates = records.rows.filter(r=>r.present && !linked.get(r.url)?.has(r.key))
  return {revisions:revisions.rows, unlinked, registerCandidates}
}
