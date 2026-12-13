/**
 * Seed script: imports 100 OFAC/DOJ case seeds into seo_content table,
 * then generates narrative / FAQ / meta / structured_data via Qwen LLM.
 *
 * Usage:
 *   npx tsx scripts/seed-case-studies.ts
 */

import fs from 'fs'
import path from 'path'
import { db } from '../src/lib/server/db'
import { generateCaseContent } from '../src/lib/server/seo-content-generator'


interface RawCaseSeed {
  slug: string
  title: string
  year: number
  entities: string[]
  industry_focus: string
  amount_usd: number | null
  source_kind: 'official' | 'OFAC SDN designation' | 'DOJ press release'
  source_urls: string[]
  verified_facts: string[]
  risk_types: string[]
  legal_disclaimer: string
}

async function main() {
  const seedPath = path.join(process.cwd(), 'data', 'seed-cases.json')
  const rawSeeds: RawCaseSeed[] = JSON.parse(fs.readFileSync(seedPath, 'utf8'))

  console.log(`Found ${rawSeeds.length} case seeds. Starting import...\n`)

  let success = 0
  let failed = 0
  let skipped = 0

  for (let i = 0; i < rawSeeds.length; i++) {
    const seed = rawSeeds[i]
    console.log(`[${i + 1}/${rawSeeds.length}] Processing: ${seed.slug}`)

    try {
      // Legacy material is draft-only. Multiple sources require explicit fact mappings.
      if (seed.source_urls.length !== 1 || !seed.verified_facts.length) throw new Error('Use energy-cases.mjs for explicit references')
      if ((await db.query('SELECT 1 FROM seo_content WHERE slug=$1', [seed.slug])).rowCount) {
        skipped++
        continue
      }
      const generated = await generateCaseContent(seed)

      const result = await db.query(`
        INSERT INTO seo_content(slug,content_type,title,year,verified_facts,source_urls,source_kind,risk_types,
          entities,industry_focus,amount_usd,legal_disclaimer,narrative,meta_description,meta_keywords,faq,
          structured_data,published,internal_only,review_status)
        VALUES ($1,'case_study',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,false,true,'draft')
        ON CONFLICT (slug) DO NOTHING
      `, [seed.slug,seed.title,seed.year,JSON.stringify(seed.verified_facts.map(fact => ({ fact, source_index: 0 }))),
        seed.source_urls,seed.source_kind,seed.risk_types,seed.entities,seed.industry_focus,seed.amount_usd,
        seed.legal_disclaimer,generated.narrative,generated.meta_description,generated.meta_keywords,
        JSON.stringify(generated.faq),JSON.stringify(generated.structured_data)])
      if (!result.rowCount) {
        skipped++
        continue
      }
      success++
      console.log(`  -> OK (${seed.source_kind})`)
    } catch (err) {
      console.error(`  -> FAILED:`, err instanceof Error ? err.message : String(err))
      failed++
    }
  }

  console.log(`\n=== Import Complete ===`)
  console.log(`Success: ${success}`)
  console.log(`Failed:  ${failed}`)
  console.log(`Skipped: ${skipped}`)

  await db.end()
  process.exit(failed > 0 ? 1 : 0)
}

main()
