#!/usr/bin/env node
/**
 * sync-opensanctions.mjs
 *
 * 下载 OpenSanctions 合并 CSV 并通过 PostgreSQL COPY 高效导入。
 * 策略：PostgreSQL native COPY（不在 JS 中解析 CSV，避免内存爆炸）
 *
 *   1. 检查 index.json 版本 — 与上次相同则跳过
 *   2. 下载 CSV 到临时文件（流式，低内存）
 *   3. 创建 raw staging 表（16 列全为 TEXT）
 *   4. PostgreSQL COPY 导入 raw staging（复用同步事务的数据库连接）
 *   5. INSERT ... SELECT 转换并合并到 sanctions_entries
 *   6. 删除不在 staging 中的旧条目
 *   7. 写日志，清理
 *
 * 环境变量：
 *   DATABASE_URL       PostgreSQL 连接串（必填）
 *   FORCE_SYNC         设为 "1" 忽略版本检查
 *   LOCAL_INDEX         JSON with the exact CSV manifest and required source indexes for LOCAL_CSV
 */

import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import os from 'node:os'
import { pipeline } from 'node:stream/promises'
import { from as copyFrom } from 'pg-copy-streams'
import pg from 'pg'
import { downloadToFile, fetchJson } from './lib/http-client.mjs'
import { readSnapshotMetadata, requiredSanctionsSourceKeys, validateSnapshotRows } from './lib/sanctions-snapshot-quality.mjs'
import { parseSdnControlImos } from './lib/sanctions-source-policy.mjs'

const { Pool } = pg

const DB_URL    = process.env.DATABASE_URL
const INDEX_URL = 'https://data.opensanctions.org/datasets/latest/default/index.json'
const FORCE     = process.env.FORCE_SYNC === '1'
const SYNC_LOCK_ID = 402602
// LOCAL_CSV：指向已下载的 CSV 文件路径，跳过网络下载（e.g. LOCAL_CSV=./targets.simple.csv）
const LOCAL_CSV = process.env.LOCAL_CSV ?? null
const LOCAL_INDEX = process.env.LOCAL_INDEX ?? null
const CONTROL_IMOS = parseSdnControlImos()
if (Boolean(LOCAL_INDEX) !== Boolean(LOCAL_CSV)) throw new Error('LOCAL_INDEX and LOCAL_CSV must be supplied together')
const HTTP_OPTIONS = {
  headers: { 'User-Agent': 'EnergyTradeInspection/1.0' },
  maxRedirects: 5,
  timeoutMs: 30_000,
}

if (!DB_URL) {
  throw new Error('DATABASE_URL is required; refusing to use an embedded database credential')
}

const pool = new Pool({ connectionString: DB_URL, max: 3 })

// ─── Network helpers ──────────────────────────────────────────────────────────

/**
 * 流式下载 — 不把文件整体读入内存，直接写磁盘
 */
async function downloadFile(url, dest) {
  let lastReport = 0
  const { bytes } = await downloadToFile(url, dest, {
    ...HTTP_OPTIONS,
    onProgress(received) {
      if (received - lastReport >= 10_000_000) {
        process.stdout.write(`\r  已下载 ${(received / 1_000_000).toFixed(0)} MB...`)
        lastReport = received
      }
    },
  })
  process.stdout.write(`\r  已下载 ${(bytes / 1_000_000).toFixed(0)} MB\n`)
}

async function getActiveSnapshot(client) {
  const { rows } = await client.query(`
    SELECT version, source_exported_at, source_checks, record_count, synced_at, export_checksum FROM sanctions_sync_log
    WHERE source = 'opensanctions' AND status = 'success'
    ORDER BY synced_at DESC LIMIT 1`)
  return rows[0] ?? null
}

async function verifyExport(file, resource) {
  if (!resource || !/^[a-f0-9]{40}$/i.test(resource.checksum) || fs.statSync(file).size !== resource.size) {
    throw new Error('CSV size or checksum does not match the export manifest')
  }
  const hash = createHash('sha1')
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk)
  if (hash.digest('hex') !== resource.checksum.toLowerCase()) throw new Error('CSV checksum mismatch')
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function run() {
  const startMs = Date.now()
  const client = await pool.connect()
  const stagingTable = 'sanctions_sync_candidate'
  let lockAcquired = false
  let tempDir = null
  let tempFile = null
  let candidateVersion = null
  let previous = null
  let snapshot = null

  try {
    const { rows: lockRows } = await client.query(
      'SELECT pg_try_advisory_lock($1) AS acquired',
      [SYNC_LOCK_ID],
    )
    lockAcquired = lockRows[0]?.acquired === true
    if (!lockAcquired) {
      console.log('[sync] 已有 OpenSanctions 同步正在执行，本次安全跳过')
      return
    }

    previous = await getActiveSnapshot(client)
    const localInput = LOCAL_INDEX ? JSON.parse(fs.readFileSync(LOCAL_INDEX, 'utf8')) : null
    const index = localInput?.index ?? await fetchJson(INDEX_URL, HTTP_OPTIONS)
    candidateVersion = typeof index.version === 'string' ? index.version : null
    const sourceIndexes = localInput?.sources ?? Object.fromEntries(await Promise.all(requiredSanctionsSourceKeys.map(async key => {
      try {
        return [key, await fetchJson(`https://data.opensanctions.org/datasets/latest/${key}/index.json`, HTTP_OPTIONS)]
      } catch (error) {
        throw new Error(`${key}: ${error.message}`)
      }
    })))
    snapshot = readSnapshotMetadata(index, sourceIndexes, previous)
    const resource = index.resources?.find(item => item.name === 'targets.simple.csv')
    const repeated = previous?.source_exported_at && previous.version === snapshot.version
    if (repeated && previous.export_checksum && previous.export_checksum !== resource?.checksum?.toLowerCase()) {
      throw new Error('CSV checksum changed within the accepted aggregate version')
    }
    const coverageRecorded = requiredSanctionsSourceKeys.every(key =>
      Number.isInteger(previous?.source_checks?.[key]?.screenableCount))
    if (!FORCE && !LOCAL_CSV && repeated && previous.export_checksum && coverageRecorded) {
      console.log(`[sync] Metadata rechecked for ${snapshot.version}; active snapshot age is unchanged`)
      return
    }
    if (!LOCAL_CSV && resource?.url !== `https://data.opensanctions.org/artifacts/default/${snapshot.version}/targets.simple.csv`) {
      throw new Error('CSV resource does not identify the checked OpenSanctions export')
    }

    // 2. 下载 CSV（或使用本地文件）
    let csvFile
    if (LOCAL_CSV) {
      const resolved = path.resolve(LOCAL_CSV)
      if (!fs.existsSync(resolved)) throw new Error(`LOCAL_CSV 文件不存在: ${resolved}`)
      csvFile = resolved
      console.log(`[sync] 使用本地 CSV: ${csvFile}`)
    } else {
      tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eti-opensanctions-'))
      tempFile = path.join(tempDir, 'targets.simple.csv')
      csvFile = tempFile
      console.log(`[sync] 下载 CSV: ${resource.url}`)
      await downloadFile(resource.url, csvFile)
    }
    await verifyExport(csvFile, resource)
    const fileSize = fs.statSync(csvFile).size
    console.log(`[sync] 文件大小: ${(fileSize / 1_000_000).toFixed(1)} MB`)

    await client.query('BEGIN')

    // 3. 创建 raw staging 表（列名与 CSV header 一一对应，全部 TEXT）
    // 注：不加 PRIMARY KEY，让 COPY 直接写入，之后再建索引供 DELETE 使用
    await client.query(`
      CREATE TEMP TABLE ${stagingTable} (
        id          TEXT,
        schema      TEXT,
        name        TEXT,
        aliases     TEXT,
        birth_date  TEXT,
        countries   TEXT,
        addresses   TEXT,
        identifiers TEXT,
        sanctions   TEXT,
        phones      TEXT,
        emails      TEXT,
        program_ids TEXT,
        dataset     TEXT,
        first_seen  TEXT,
        last_seen   TEXT,
        last_change TEXT
      ) ON COMMIT DROP
    `)
    await pipeline(fs.createReadStream(csvFile), client.query(copyFrom(`COPY ${stagingTable} FROM STDIN CSV HEADER`)))
    await client.query(`CREATE INDEX ON ${stagingTable} (id)`)
    const totalRows = await validateSnapshotRows(client, stagingTable, snapshot, previous, CONTROL_IMOS)

    // Reuse the identical projection for the merge and the pre-commit readback.
    const normalizedRows = `
      SELECT
        id,
        COALESCE(NULLIF(schema, ''), 'Unknown') AS schema,
        name,
        lower(name) || CASE WHEN aliases <> '' THEN ' ' || lower(aliases) ELSE '' END AS search_text,
        NULLIF(countries, '') AS countries,
        NULLIF(identifiers, '') AS identifiers,
        NULLIF(sanctions, '') AS sanctions,
        NULLIF(dataset, '') AS dataset,
        NULLIF(last_change, '')::TIMESTAMPTZ AS last_change
      FROM ${stagingTable}`
    const fields = ['schema','name','search_text','countries','identifiers','sanctions','dataset','last_change']
    const tuple = alias => fields.map(field => `${alias}.${field}`).join(', ')
    const { rowCount: upserted } = await client.query(`
      INSERT INTO sanctions_entries AS live (id, ${fields.join(', ')})
      ${normalizedRows}
      ON CONFLICT (id) DO UPDATE SET
        schema      = EXCLUDED.schema,
        name        = EXCLUDED.name,
        search_text = EXCLUDED.search_text,
        countries   = EXCLUDED.countries,
        identifiers = EXCLUDED.identifiers,
        sanctions   = EXCLUDED.sanctions,
        dataset     = EXCLUDED.dataset,
        last_change = EXCLUDED.last_change,
        synced_at   = NOW()
      WHERE (${tuple('live')}) IS DISTINCT FROM (${tuple('EXCLUDED')})
    `)

    const { rowCount: deleted } = await client.query(`
      DELETE FROM sanctions_entries e WHERE NOT EXISTS (SELECT 1 FROM ${stagingTable} s WHERE s.id = e.id)`)
    const { rows: differences } = await client.query(`
      SELECT coalesce(candidate.id, live.id) AS id FROM (${normalizedRows}) candidate
      FULL JOIN sanctions_entries live USING (id)
      WHERE candidate.id IS NULL OR live.id IS NULL OR (${tuple('live')}) IS DISTINCT FROM (${tuple('candidate')})
      LIMIT 1`)
    if (differences.length) throw new Error(`Live snapshot differs from candidate at ${differences[0].id}`)
    // A new export can turn a previously listed entity into a PSC-only entry.
    const correctPscLabels = new URL('../db/migrations/066_correct_opensanctions_psc_labels.sql', import.meta.url)
    const { rowCount: corrected } = await client.query(await fs.promises.readFile(correctPscLabels, 'utf8'))
    await client.query(`
      INSERT INTO sanctions_sync_log (source, record_count, status, duration_ms, version, source_exported_at, source_checks, export_checksum)
      VALUES ('opensanctions', $1, 'success', $2, $3, $4, $5, $6)
    `, [totalRows, Date.now() - startMs, snapshot.version, snapshot.exportedAt, snapshot.sources, resource.checksum.toLowerCase()])
    await client.query('COMMIT')
    console.log(`[sync] Accepted ${snapshot.version}: ${totalRows} rows, ${upserted} upserts, ${deleted} removals, ${corrected} PSC label corrections`)

  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    const durationMs = Date.now() - startMs
    await client.query(`
      INSERT INTO sanctions_sync_log (source, status, error_message, duration_ms, version, source_exported_at, source_checks)
      VALUES ('opensanctions', 'error', $1, $2, $3, $4, $5)
    `, [String(err.message), durationMs, candidateVersion, snapshot?.exportedAt ?? null, {
      candidate: snapshot?.sources ?? null,
      activeVersion: previous?.version ?? null,
      activeAcceptedAt: previous?.synced_at ?? null,
      activeExportedAt: previous?.source_exported_at ?? null,
    }]).catch(() => {})
    console.error('[sync] 同步失败:', err.message)
    process.exitCode = 1
  } finally {
    if (lockAcquired) {
      await client.query('SELECT pg_advisory_unlock($1)', [SYNC_LOCK_ID]).catch(() => {})
    }
    client.release()
    await pool.end()
    // 仅删除我们自己下载的临时文件，保留 LOCAL_CSV 用户指定的文件
    if (tempFile) {
      try { fs.rmSync(tempFile, { force: true }) } catch {}
    }
    if (tempDir) {
      try { fs.rmdirSync(tempDir) } catch {}
    }
  }
}

run()
