import assert from 'node:assert/strict'

export async function verifyTradeIdentity(database, request, seller) {
  const trade = async input => (await request('/api/trade', { seller, vessel: '', ...input })).json()
  const byImo = await trade({ imo: '9569671' })
  assert.equal(byImo.vessel.imo, '9569671', 'An IMO-only input must screen the vessel')
  assert.equal(byImo.vessel.sanctionStatus, 'listed')
  assert.equal(byImo.verdict, 'block')

  const { rows: [dino] } = await database.query("SELECT sanctions FROM sanctions_entries WHERE id='dino'")
  try {
    for (const empty of [null, '   ', '\t\n']) {
      await database.query("UPDATE sanctions_entries SET sanctions=$1 WHERE id='dino'", [empty])
      const withoutEvidence = await trade({ imo: '9569671' })
      assert.equal(withoutEvidence.vessel.sanctionStatus, 'not_listed')
    }
  } finally {
    await database.query("UPDATE sanctions_entries SET sanctions=$1 WHERE id='dino'", [dino.sanctions])
  }

  const nameOnly = await trade({ vessel: 'DINO I' })
  assert.equal(nameOnly.vessel.sanctionStatus, 'unknown')
  assert.equal(nameOnly.verdict, 'review')
  assert.ok(nameOnly.flags.some(f => f.code === 'SANCTION_NAME_MATCH' && f.target === 'vessel'))
  assert.equal(nameOnly.vessel.imo, null, 'An inferred IMO cannot become the watch identity')

  const crossType = await trade({ seller: 'DINO I' })
  assert.equal(crossType.seller.sanctionStatus, 'not_listed')
  await database.query(`INSERT INTO sanctions_entries(id,schema,name,search_text,sanctions,dataset)
    SELECT 'eti-test-namesake','Company',$1,lower($1),sanctions,dataset FROM sanctions_entries WHERE id='dino'`, [seller])
  try {
    const namesake = await trade({})
    assert.equal(namesake.seller.sanctionStatus, 'unknown')
    assert.equal(namesake.verdict, 'review')
    assert.ok(namesake.flags.some(f => f.code === 'SANCTION_NAME_MATCH' && f.target === 'seller'))
  } finally {
    await database.query("DELETE FROM sanctions_entries WHERE id='eti-test-namesake'")
  }
}

export async function verifyEntityChecks(database, request, seller) {
  const fetchEntity = async id => (await (await request('/api/entity/' + id)).json()).data
  const id = 'eti-acceptance-seller'
  const { rows: [original] } = await database.query('SELECT metadata_json,sanction_status FROM entities WHERE id=$1', [id])
  try {
    await database.query("UPDATE entities SET metadata_json=metadata_json-'beneficial_owners'-'directors',sanction_status='unknown' WHERE id=$1", [id])
    const missing = await (await request('/api/trade', { seller, vessel: '' })).json()
    assert.equal(missing.relatedPartyCheck.status, 'incomplete')
    assert.match(missing.relatedPartyCheck.issues.join(' '), /Director information unavailable/)
    assert.match(missing.relatedPartyCheck.issues.join(' '), /Beneficial-owner information unavailable/)
    assert.equal(missing.verdict, 'review')
    await database.query('ALTER TABLE sanctions_entries RENAME TO eti_acceptance_unavailable_list')
    try {
      assert.equal((await fetchEntity(id)).sanctionStatus, 'unknown')
      assert.equal((await database.query('SELECT sanction_status FROM entities WHERE id=$1', [id])).rows[0].sanction_status, 'unknown')
    } finally {
      await database.query('ALTER TABLE eti_acceptance_unavailable_list RENAME TO sanctions_entries')
    }
    assert.equal((await fetchEntity(id)).sanctionStatus, 'not_listed')
    await database.query(`INSERT INTO entities(id,entity_type,name,normalized_name,slug,imo,country,jurisdiction_flag,sanction_status,authenticity_score,risk_level,score_breakdown_json,metadata_json,last_verified)
      VALUES ('os-dino','vessel','DINO I','dino i','fixture-dino','9569671','xx','xx','listed',65,'critical','{}','{}',NOW())`)
    assert.equal((await fetchEntity('os-dino')).sanctionStatus, 'listed')
    const { rows: [listing] } = await database.query("SELECT dataset,sanctions FROM sanctions_entries WHERE id='dino'")
    try {
      for (const [dataset, sanctions] of [['US OCC Enforcement Actions', 'IRAN'], [null, null]]) {
        await database.query("UPDATE sanctions_entries SET dataset=$1,sanctions=$2 WHERE id='dino'", [dataset,sanctions])
        assert.equal((await fetchEntity('os-dino')).sanctionStatus, 'not_listed')
      }
    } finally {
      await database.query("UPDATE sanctions_entries SET dataset=$1,sanctions=$2 WHERE id='dino'", [listing.dataset,listing.sanctions])
    }
  } finally {
    await database.query("DELETE FROM entities WHERE id='os-dino'")
    await database.query('UPDATE entities SET metadata_json=$1,sanction_status=$2 WHERE id=$3',[original.metadata_json,original.sanction_status,id])
  }
}

// Start the application with QWEN_BASE_URL and ETI_TEST_EXTRACTOR_URL set to the same loopback URL.
// Only extraction is simulated. The upload, parser, sanctions queries and persisted report run normally.
export async function verifyDocumentChecks(database, request) {
  const url = new URL(process.env.ETI_TEST_EXTRACTOR_URL)
  assert.equal(url.hostname, '127.0.0.1')
  assert.equal(url.href, new URL(process.env.QWEN_BASE_URL).href)
  const { createServer } = await import('node:http')
  const { default: ExcelJS } = await import('exceljs')
  const server = createServer(async (req,res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const tradeParams = JSON.parse(body).messages.at(-1).content.startsWith('Extract trade parameters')
    const output = tradeParams ? {} : {entities:[{type:'vessel',name:'Renamed tanker',imo:'9569671'}]}
    res.writeHead(200, {'content-type':'application/json'})
    res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify(output)}}]}))
  })
  await new Promise((resolve,reject) => { server.once('error',reject); server.listen(Number(url.port),'127.0.0.1',resolve) })
  try {
    const workbook = new ExcelJS.Workbook()
    workbook.addWorksheet('Trade').addRow(['Cargo inspection for renamed tanker with the supplied permanent IMO 9569671.'])
    const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    const bytes = await workbook.xlsx.writeBuffer()
    const screen = async () => {
      const data = new FormData()
      data.append('file',new Blob([bytes],{type}),'fixture.xlsx')
      return (await request('/api/screen',data)).json()
    }
    const report = await screen()
    assert.equal(report.entities[0].sanctionStatus,'listed')
    assert.equal(report.sanctionsSnapshot.status,'current')
    assert.equal(report.overallRisk,'critical')
    await database.query('ALTER TABLE sanctions_entries RENAME TO eti_acceptance_unavailable_list')
    try {
      const degraded = await screen()
      assert.equal(degraded.entities[0].sanctionStatus,'unknown')
      assert.equal(degraded.entities[0].needsManualReview,true)
      assert.ok(degraded.degraded_sources.includes('Renamed tanker'))
    } finally {
      await database.query('ALTER TABLE eti_acceptance_unavailable_list RENAME TO sanctions_entries')
    }
  } finally { await new Promise(resolve => server.close(resolve)) }
}

export async function verifyMonitorVerdicts(database, request, seller) {
  const vessel = 'Fixture unrelated tanker'
  const search = async () => (await (await request('/api/watchlist/trades')).json()).items.find(t => t.vessel_name === vessel)
  await database.query(`INSERT INTO fraud_alerts(id,source,source_name,source_url,company_name,normalized_name)
    VALUES ('eti-monitor-fraud','fixture','Fixture fraud notice','https://fixture.invalid',$1,'fixture')`,[seller])
  try {
    const trade = await (await request('/api/trade',{seller,vessel})).json()
    assert.ok(trade.flags.some(f => f.code === 'FRAUD_REVIEW'))
    assert.equal(trade.verdict,'review')
    await request('/api/watchlist/trades',{sellerName:seller,vesselName:vessel,tradeSessionId:trade.id})
    await request('/api/watchlist/trades/refresh',{})
    const latest = await search()
    assert.equal(latest.last_complete_screening.verdict,'review')
    assert.match(latest.last_complete_screening.nameMatchSources.join(' '), /industry notice/i)
    await database.query("UPDATE fraud_alerts SET source='hidden' WHERE id='coverage-c'")
    try {
      const partial = await (await request('/api/trade',{seller,vessel})).json()
      assert.ok(partial.flags.some(f => f.code === 'FRAUD_CHECK_INCOMPLETE'))
      assert.ok(partial.flags.some(f => f.code === 'FRAUD_REVIEW'))
      assert.equal(partial.verdict, 'review')
    } finally {
      await database.query("UPDATE fraud_alerts SET source='fuelscamalert' WHERE id='coverage-c'")
    }
    await database.query('ALTER TABLE fraud_alerts RENAME TO eti_hidden_industry')
    try {
      await request('/api/watchlist/trades/refresh',{})
      const failed = await search()
      assert.deepEqual(failed.last_complete_screening,latest.last_complete_screening)
      assert.match(failed.last_screening_attempt.issues.join(' '),/industry check incomplete/i)
      assert.equal(failed.last_screening_attempt.verdict,'review')
    } finally {
      await database.query('ALTER TABLE eti_hidden_industry RENAME TO fraud_alerts')
    }
    await database.query("UPDATE fraud_alerts SET suspicious_domain='reported.invalid' WHERE id='eti-monitor-fraud'")
    await database.query(`UPDATE watched_trades SET last_screening_attempt=last_screening_attempt || '{"sellerDomain":"reported.invalid"}'::jsonb WHERE id=$1`,[latest.id])
    await request('/api/watchlist/trades/refresh',{})
    assert.equal((await search()).last_complete_screening.verdict,'block')
    await database.query('UPDATE watched_trades SET last_screening_attempt=NULL,last_complete_screening=NULL WHERE id=$1',[latest.id])
    const { rows: [user] } = await database.query("SELECT plan FROM users WHERE id='eti-acceptance'")
    try {
      await database.query("UPDATE users SET plan='enterprise' WHERE id='eti-acceptance'")
      assert.match(await (await request('/watchlist')).text(), /Not recorded/i)
      await database.query(`UPDATE watched_trades SET last_screening_attempt='{"relatedPartyCheck":{}}'::jsonb WHERE id=$1`, [latest.id])
      assert.match(await (await request('/watchlist')).text(), /Not recorded/i)
    } finally {
      await database.query("UPDATE users SET plan=$1 WHERE id='eti-acceptance'", [user.plan])
    }
  } finally {
    await database.query("DELETE FROM fraud_alerts WHERE id='eti-monitor-fraud'")
    await database.query("DELETE FROM watched_trades WHERE user_id='eti-acceptance' AND vessel_name=$1",[vessel])
  }
}
