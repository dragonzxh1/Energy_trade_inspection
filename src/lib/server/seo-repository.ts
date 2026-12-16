import { db } from './db'
import { type ExampleRow, relatedQuestions, verifiedExample } from './guide-examples'
import {
  type DistributionStatus,
  DISTRIBUTION_STATUS,
  ensureCommoditySlug,
  type IntelligenceCommoditySlug,
  isIntelligenceContentType,
  type ReviewStatus,
  REVIEW_STATUS,
  slugifyContentValue,
} from '@/lib/intelligence'
import type { TelegramInputContract } from '@/lib/server/telegram-input'

export interface SeoFact {
  fact: string
  source_index?: number
  locator?: string
  publisher?: string
  source_date?: string
}

export interface SeoFaqItem {
  question: string
  answer: string
  fact_index?: number
  support_indexes?: number[]
  guide?: { path: string, zh: string }
}

export interface LanguageVariants {
  website_en?: {
    title?: string
    summary?: string
    article?: string
  }
  wechat_zh?: {
    title?: string
    summary?: string
    article?: string
    image_suggestions?: string[]
    alternate_titles?: string[]
  }
}

export interface SourceDocumentMeta {
  source_file_name?: string
  source_date?: string
  media_type?: string
  sender_label?: string
  storage_path?: string
  source_url?: string
}

export interface SeoContent {
  id: string
  content_type:
    | 'case_study'
    | 'risk_topic'
    | 'country_profile'
    | 'market_brief'
    | 'commodity_update'
    | 'intelligence_article'
  slug: string
  title: string
  year: number | null
  verified_facts: SeoFact[]
  source_urls: string[]
  source_level: string
  source_kind: string
  risk_types: string[]
  entities: string[]
  industry_focus: string | null
  amount_usd: number | null
  legal_disclaimer: string
  narrative: string | null
  meta_description: string | null
  meta_keywords: string[] | null
  faq: SeoFaqItem[] | null
  structured_data: Record<string, unknown> | null
  published: boolean
  indexed_at: Date | null
  page_views: number
  created_at: Date
  updated_at: Date
  commodity: IntelligenceCommoditySlug | null
  subcommodity: string | null
  region: string | null
  content_subtype: string | null
  source_channel: string | null
  source_message_id: string | null
  source_file_hash: string | null
  source_file_name: string | null
  source_published_at: Date | null
  parser_confidence: number | null
  review_status: ReviewStatus
  distribution_status: DistributionStatus
  language_variants: LanguageVariants | null
  source_document_json: SourceDocumentMeta | null
  key_facts: string[] | null
  why_it_matters: string | null
  internal_only: boolean
}

export interface ListSeoFilters {
  type?:
    | 'case_study'
    | 'risk_topic'
    | 'country_profile'
    | 'market_brief'
    | 'commodity_update'
    | 'intelligence_article'
  types?: SeoContent['content_type'][]
  published?: boolean
  year?: number
  case_query?: string
  case_group?: 'decisions' | 'ships' | 'gas'
  risk_type?: string
  entity?: string
  industry_focus?: string
  source_kind?: string
  commodity?: IntelligenceCommoditySlug
  region?: string
  content_subtype?: string
  review_status?: ReviewStatus
  distribution_status?: DistributionStatus
  internal_only?: boolean
  limit?: number
  offset?: number
  orderBy?: string
  orderDir?: 'ASC' | 'DESC'
}

export interface ContentIngestionItem {
  id: string
  source_channel: string
  source_message_id: string
  sender_label: string | null
  media_type: string
  file_name: string
  file_hash: string | null
  file_size_bytes: number | null
  message_timestamp: Date
  storage_path: string | null
  source_url: string | null
  processing_status: 'queued' | 'parsed' | 'drafted' | 'review' | 'published' | 'failed'
  parser_confidence: number | null
  commodity: IntelligenceCommoditySlug | null
  region: string | null
  extracted_title: string | null
  extracted_summary: string | null
  raw_payload_json: Record<string, unknown> | null
  error_message: string | null
  created_at: Date
  updated_at: Date
}

export interface IngestionQueueInput {
  source_channel: string
  source_message_id: string
  sender_label?: string | null
  media_type: string
  file_name: string
  file_hash?: string | null
  file_size_bytes?: number | null
  message_timestamp: string
  storage_path?: string | null
  source_url?: string | null
  processing_status?: ContentIngestionItem['processing_status']
  parser_confidence?: number | null
  commodity?: string | null
  region?: string | null
  extracted_title?: string | null
  extracted_summary?: string | null
  raw_payload_json?: Record<string, unknown> | null
  error_message?: string | null
}

export interface TelegramInputPersistenceResult {
  item: ContentIngestionItem
  message_id: string
  attachment_id: string
  processing_run_id: string
}

export interface IntelligenceStats {
  totalPublished: number
  totalDrafts: number
  commodityCounts: Array<{ commodity: IntelligenceCommoditySlug; count: number }>
  subtypeCounts: Array<{ content_subtype: string; count: number }>
}

export interface AdminContentOpsSnapshot {
  ingestionQueue: ContentIngestionItem[]
  parsedKnowledgeEntries: SeoContent[]
  draftArticles: SeoContent[]
  reviewQueue: SeoContent[]
  stats: IntelligenceStats
}

const ALLOWED_ORDER_COLUMNS: Record<string, string> = {
  updated_at: 'updated_at',
  created_at: 'created_at',
  year: 'year',
  amount_usd: 'amount_usd',
  source_published_at: 'source_published_at',
  parser_confidence: 'parser_confidence',
  page_views: 'page_views',
  title: 'title',
}

function parseJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T
    } catch {
      return null
    }
  }
  return value as T
}

function serializeForPg(value: unknown, column: string): unknown {
  if (value === undefined || value === null) return value
  if (['verified_facts', 'faq', 'structured_data', 'language_variants', 'source_document_json', 'key_facts', 'raw_payload_json'].includes(column)) {
    return JSON.stringify(value)
  }
  return value
}

function normalizeSeoRow(row: SeoContent): SeoContent {
  return {
    ...row,
    commodity: ensureCommoditySlug(row.commodity) ?? null,
    language_variants: parseJson<LanguageVariants>(row.language_variants),
    verified_facts: parseJson<SeoFact[]>(row.verified_facts) ?? [],
    faq: parseJson<SeoFaqItem[]>(row.faq),
    structured_data: parseJson<Record<string, unknown>>(row.structured_data),
    source_document_json: parseJson<SourceDocumentMeta>(row.source_document_json),
    key_facts: parseJson<string[]>(row.key_facts),
  }
}

function normalizeIngestionRow(row: ContentIngestionItem): ContentIngestionItem {
  return {
    ...row,
    commodity: ensureCommoditySlug(row.commodity) ?? null,
    raw_payload_json: parseJson<Record<string, unknown>>(row.raw_payload_json),
  }
}

function resolveOrderBy(orderBy?: string, orderDir?: 'ASC' | 'DESC'): string {
  const column = orderBy ? ALLOWED_ORDER_COLUMNS[orderBy] : null
  const direction = orderDir === 'ASC' ? 'ASC' : 'DESC'
  return column ? `${column} ${direction}` : 'updated_at DESC'
}

export function buildSeoSlug(title: string, fallbackPrefix = 'content'): string {
  const normalized = slugifyContentValue(title)
  return normalized || `${fallbackPrefix}-${Date.now()}`
}

export async function getSeoContentBySlug(slug: string): Promise<SeoContent | null> {
  const result = await db.query<SeoContent>(
    `SELECT * FROM seo_content WHERE slug = $1`,
    [slug],
  )
  return result.rows[0] ? normalizeSeoRow(result.rows[0]) : null
}

// Require the published digest and the original position, even for related reading.
export async function listGuideExamples(path: string) {
  const related = relatedQuestions[path]
  const { rows } = await db.query<ExampleRow>(`
    SELECT s.slug, q.n::int AS ordinal, q.item AS faq, s.verified_facts::jsonb AS facts, s.source_urls AS urls,
      CASE WHEN q.item->'guide'->>'path'=$1 THEN q.item->'guide'->>'zh' ELSE $4::text END AS zh,
      (q.item->'guide'->>'path'=$1) IS TRUE AS primary_link,
      r.payload->'item'->'questions'->(q.n::int-1) AS reviewed_question,
      r.payload->'item'->'facts' AS reviewed_facts, r.payload->'item'->'sources' AS reviewed_sources
    FROM seo_content s
    JOIN case_events e ON e.page_id=s.id AND e.slug=s.slug
    JOIN case_revisions r ON r.event_key=e.event_key AND r.digest=s.source_file_hash AND r.state='published'
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s.faq::jsonb)='array' THEN s.faq::jsonb ELSE '[]'::jsonb END
    ) WITH ORDINALITY q(item,n)
    WHERE s.published AND NOT s.internal_only AND s.content_type='case_study' AND s.review_status='published'
      AND ((q.item->'guide'->>'path'=$1 AND coalesce(q.item->'guide'->>'zh','')<>'')
        OR (s.slug=$2 AND q.item->>'question'=$3))
      AND q.item->>'question'=r.payload->'item'->'questions'->(q.n::int-1)->>'question'
      AND q.item->>'answer'=r.payload->'item'->'questions'->(q.n::int-1)->>'answer'
      AND (q.item->'guide') IS NOT DISTINCT FROM (r.payload->'item'->'questions'->(q.n::int-1)->'guide')
      AND jsonb_typeof(q.item->'fact_index')='number'
    ORDER BY primary_link DESC,s.year DESC NULLS LAST,s.slug,q.n LIMIT 3
  `, [path, related?.slug, related?.question, related?.zh])
  const examples = rows.map(row => ({ primary: row.primary_link, value: verifiedExample(row) }))
  const primary = examples.some(x => x.primary && x.value)
  return examples.flatMap(x => x.value && (x.primary || !primary) ? [x.value] : []).slice(0, 2)
}

// Keep the main trading questions reachable when a large batch of historical records arrives.
export async function listCaseQuestions() {
  const topics = ['Fake trading', 'Tank storage', 'False documents', 'Payment diversion', 'EN590', 'Vessel identity']
  const preferred = ['Buyer verification', 'Cargo verification', 'Invoice financing', 'Impersonation', 'Order confirmation', 'Sanctions']
  const { rows } = await db.query<{ topic: string, slug: string, question: string }>(`
    SELECT DISTINCT ON (risk_types[1]) risk_types[1] AS topic, slug, faq::jsonb->0->>'question' AS question
    FROM seo_content
    WHERE published AND NOT internal_only AND content_type='case_study' AND review_status='published'
      AND risk_types[1] = ANY($1::text[]) AND coalesce(faq::jsonb->0->>'question', '') <> ''
      AND jsonb_typeof(faq::jsonb->0->'fact_index') = 'number'
    ORDER BY risk_types[1], ($2::text[])[array_position($1::text[],risk_types[1])] = ANY(risk_types) DESC,
      (content_subtype='Ship specification') ASC NULLS LAST, year DESC NULLS LAST, slug ASC
  `, [topics, preferred])
  return rows.sort((a,b) => topics.indexOf(a.topic) - topics.indexOf(b.topic))
}

function seoWhere(filters: ListSeoFilters) {
  const conditions: string[] = []
  const values: unknown[] = []
  let paramIndex = 1

  if (filters.type !== undefined) {
    conditions.push(`content_type = $${paramIndex++}`)
    values.push(filters.type)
  }
  if (filters.types && filters.types.length > 0) {
    conditions.push(`content_type = ANY($${paramIndex++})`)
    values.push(filters.types)
  }
  if (filters.published !== undefined) {
    conditions.push(`published = $${paramIndex++}`)
    values.push(filters.published)
  }
  if (filters.year !== undefined) {
    conditions.push(`year = $${paramIndex++}`)
    values.push(filters.year)
  }
  if (filters.risk_type !== undefined) {
    conditions.push(`$${paramIndex++} = ANY(risk_types)`)
    values.push(filters.risk_type)
  }
  if (filters.entity !== undefined) {
    conditions.push(`$${paramIndex++} = ANY(entities)`)
    values.push(filters.entity)
  }
  if (filters.industry_focus !== undefined) {
    conditions.push(`industry_focus = $${paramIndex++}`)
    values.push(filters.industry_focus)
  }
  if (filters.source_kind !== undefined) {
    conditions.push(`source_kind = $${paramIndex++}`)
    values.push(filters.source_kind)
  }
  if (filters.commodity !== undefined) {
    conditions.push(`commodity = $${paramIndex++}`)
    values.push(filters.commodity)
  }
  if (filters.region !== undefined) {
    conditions.push(`region = $${paramIndex++}`)
    values.push(filters.region)
  }
  if (filters.content_subtype !== undefined) {
    conditions.push(`content_subtype = $${paramIndex++}`)
    values.push(filters.content_subtype)
  }
  if (filters.review_status !== undefined) {
    conditions.push(`review_status = $${paramIndex++}`)
    values.push(filters.review_status)
  }
  if (filters.distribution_status !== undefined) {
    conditions.push(`distribution_status = $${paramIndex++}`)
    values.push(filters.distribution_status)
  }
  if (filters.internal_only !== undefined) {
    conditions.push(`internal_only = $${paramIndex++}`)
    values.push(filters.internal_only)
  }

  if (filters.type === 'case_study') {
    const groups = {
      decisions: "COALESCE(content_subtype, '') NOT IN ('Ship specification', 'Trade authorization', 'Authorization change')",
      ships: "content_subtype = 'Ship specification'",
      gas: "content_subtype IN ('Trade authorization', 'Authorization change')",
    }
    if (filters.case_group) conditions.push(groups[filters.case_group])
    const term = filters.case_query?.trim().slice(0, 120)
    if (term) {
      // Literal substring matching keeps characters in company names and docket IDs intact.
      // Search only public-facing fields, not internal review notes or raw source payloads.
      conditions.push(`strpos(lower(concat_ws(' ', title, array_to_string(entities, ' '),
        array_to_string(risk_types, ' '), industry_focus, region, narrative,
        (SELECT string_agg(f->>'fact', ' ') FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(verified_facts::jsonb)='array' THEN verified_facts::jsonb ELSE '[]'::jsonb END) f),
        (SELECT string_agg(q->>'question', ' ') FROM jsonb_array_elements(
          CASE WHEN jsonb_typeof(faq::jsonb)='array' THEN faq::jsonb ELSE '[]'::jsonb END) q))),
        lower($${paramIndex++})) > 0`)
      values.push(term.replace(/^IMO[ #:-]*(\d{7})$/i, '$1'))
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''
  return { whereClause, values }
}

export async function listSeoContent(filters: ListSeoFilters = {}): Promise<SeoContent[]> {
  const { whereClause, values } = seoWhere(filters)
  let paramIndex = values.length + 1
  const orderBy = resolveOrderBy(filters.orderBy, filters.orderDir)
  const limit = filters.limit ?? 100
  const offset = filters.offset ?? 0

  const result = await db.query<SeoContent>(
    `SELECT * FROM seo_content ${whereClause} ORDER BY ${orderBy} NULLS LAST, slug ASC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`,
    [...values, limit, offset],
  )

  return result.rows.map(normalizeSeoRow)
}

export async function countSeoContent(
  filters: Omit<ListSeoFilters, 'limit' | 'offset' | 'orderBy' | 'orderDir'> = {},
): Promise<number> {
  const { whereClause, values } = seoWhere(filters)
  const result = await db.query<{ count: string }>(
    `SELECT COUNT(*) AS count FROM seo_content ${whereClause}`,
    values,
  )
  return parseInt(result.rows[0]?.count ?? '0', 10)
}

export async function upsertSeoContent(
  data: Partial<SeoContent> & { slug: string; content_type: string },
): Promise<SeoContent> {
  const columns = Object.keys(data).filter((key) => data[key as keyof typeof data] !== undefined)
  const values = columns.map((column) => serializeForPg(data[column as keyof typeof data], column))
  const placeholders = columns.map((_, index) => `$${index + 1}`)
  const updates = columns
    .filter((column) => column !== 'slug')
    .map((column, index) => `${column} = $${index + columns.length + 1}`)

  const query = `
    INSERT INTO seo_content (${columns.join(', ')})
    VALUES (${placeholders.join(', ')})
    ON CONFLICT (slug) DO UPDATE SET ${updates.join(', ')}, updated_at = now()
    RETURNING *
  `

  const result = await db.query<SeoContent>(
    query,
    [...values, ...values.filter((_, index) => columns[index] !== 'slug')],
  )

  return normalizeSeoRow(result.rows[0])
}

export async function incrementPageViews(slug: string): Promise<void> {
  await db.query(`UPDATE seo_content SET page_views = page_views + 1 WHERE slug = $1`, [slug])
}

export async function getSeoStats(): Promise<{
  totalCases: number
  totalAmount: number | null
  byYear: Record<number, number>
  byRiskType: Record<string, number>
  bySourceKind: Record<string, number>
}> {
  const [totalResult, amountResult, yearResult, riskResult, sourceResult] = await Promise.all([
    db.query<{ count: string }>(`SELECT COUNT(*) AS count FROM seo_content WHERE content_type = 'case_study' AND published = true AND internal_only = false`),
    db.query<{ total: string | null }>(`SELECT SUM(amount_usd) AS total FROM seo_content WHERE content_type = 'case_study' AND published = true AND internal_only = false`),
    db.query<{ year: number; count: string }>(`SELECT year, COUNT(*) AS count FROM seo_content WHERE content_type = 'case_study' AND published = true AND internal_only = false AND year IS NOT NULL GROUP BY year ORDER BY year DESC`),
    db.query<{ risk_type: string; count: string }>(`SELECT UNNEST(risk_types) AS risk_type, COUNT(*) AS count FROM seo_content WHERE content_type = 'case_study' AND published = true AND internal_only = false GROUP BY UNNEST(risk_types) ORDER BY count DESC`),
    db.query<{ source_kind: string; count: string }>(`SELECT source_kind, COUNT(*) AS count FROM seo_content WHERE content_type = 'case_study' AND published = true AND internal_only = false GROUP BY source_kind ORDER BY count DESC`),
  ])

  return {
    totalCases: parseInt(totalResult.rows[0]?.count ?? '0', 10),
    totalAmount: amountResult.rows[0]?.total ? parseFloat(amountResult.rows[0].total) : null,
    byYear: Object.fromEntries(yearResult.rows.map((row) => [row.year, parseInt(row.count, 10)])),
    byRiskType: Object.fromEntries(riskResult.rows.map((row) => [row.risk_type, parseInt(row.count, 10)])),
    bySourceKind: Object.fromEntries(sourceResult.rows.map((row) => [row.source_kind, parseInt(row.count, 10)])),
  }
}

export async function getIntelligenceStats(): Promise<IntelligenceStats> {
  const [publishedResult, draftResult, commodityResult, subtypeResult] = await Promise.all([
    db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM seo_content
       WHERE content_type = ANY($1) AND published = true AND internal_only = false`,
      [Array.from(['market_brief', 'commodity_update', 'intelligence_article'])],
    ),
    db.query<{ count: string }>(
      `SELECT COUNT(*) AS count
       FROM seo_content
       WHERE content_type = ANY($1) AND review_status = 'draft'`,
      [Array.from(['market_brief', 'commodity_update', 'intelligence_article'])],
    ),
    db.query<{ commodity: IntelligenceCommoditySlug; count: string }>(
      `SELECT commodity, COUNT(*) AS count
       FROM seo_content
       WHERE content_type = ANY($1) AND published = true AND commodity IS NOT NULL AND internal_only = false
       GROUP BY commodity
       ORDER BY count DESC`,
      [Array.from(['market_brief', 'commodity_update', 'intelligence_article'])],
    ),
    db.query<{ content_subtype: string; count: string }>(
      `SELECT content_subtype, COUNT(*) AS count
       FROM seo_content
       WHERE content_type = ANY($1) AND content_subtype IS NOT NULL
       GROUP BY content_subtype
       ORDER BY count DESC`,
      [Array.from(['market_brief', 'commodity_update', 'intelligence_article'])],
    ),
  ])

  return {
    totalPublished: parseInt(publishedResult.rows[0]?.count ?? '0', 10),
    totalDrafts: parseInt(draftResult.rows[0]?.count ?? '0', 10),
    commodityCounts: commodityResult.rows.map((row) => ({
      commodity: row.commodity,
      count: parseInt(row.count, 10),
    })),
    subtypeCounts: subtypeResult.rows.map((row) => ({
      content_subtype: row.content_subtype,
      count: parseInt(row.count, 10),
    })),
  }
}

export async function upsertContentIngestionItem(input: IngestionQueueInput): Promise<ContentIngestionItem> {
  const normalizedCommodity = ensureCommoditySlug(input.commodity) ?? null
  const processingStatus = input.processing_status ?? 'queued'

  const result = await db.query<ContentIngestionItem>(
    `
      INSERT INTO content_ingestion_queue (
        source_channel, source_message_id, sender_label, media_type, file_name,
        file_hash, file_size_bytes, message_timestamp, storage_path, source_url,
        processing_status, parser_confidence, commodity, region, extracted_title,
        extracted_summary, raw_payload_json, error_message
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18
      )
      ON CONFLICT (source_channel, source_message_id) DO UPDATE SET
        sender_label = EXCLUDED.sender_label,
        media_type = EXCLUDED.media_type,
        file_name = EXCLUDED.file_name,
        file_hash = EXCLUDED.file_hash,
        file_size_bytes = EXCLUDED.file_size_bytes,
        message_timestamp = EXCLUDED.message_timestamp,
        storage_path = EXCLUDED.storage_path,
        source_url = EXCLUDED.source_url,
        processing_status = EXCLUDED.processing_status,
        parser_confidence = EXCLUDED.parser_confidence,
        commodity = EXCLUDED.commodity,
        region = EXCLUDED.region,
        extracted_title = EXCLUDED.extracted_title,
        extracted_summary = EXCLUDED.extracted_summary,
        raw_payload_json = EXCLUDED.raw_payload_json,
        error_message = EXCLUDED.error_message,
        updated_at = now()
      RETURNING *
    `,
    [
      input.source_channel,
      input.source_message_id,
      input.sender_label ?? null,
      input.media_type,
      input.file_name,
      input.file_hash ?? null,
      input.file_size_bytes ?? null,
      input.message_timestamp,
      input.storage_path ?? null,
      input.source_url ?? null,
      processingStatus,
      input.parser_confidence ?? null,
      normalizedCommodity,
      input.region ?? null,
      input.extracted_title ?? null,
      input.extracted_summary ?? null,
      serializeForPg(input.raw_payload_json ?? null, 'raw_payload_json'),
      input.error_message ?? null,
    ],
  )

  return normalizeIngestionRow(result.rows[0])
}

export async function persistTelegramInput(
  input: TelegramInputContract,
): Promise<TelegramInputPersistenceResult> {
  const client = await db.connect()
  try {
    await client.query('BEGIN')

    const messageResult = await client.query<{ id: string }>(
      `
        INSERT INTO telegram_messages (
          schema_version, source_channel, telegram_chat_id, telegram_message_id,
          telegram_message_date, sender_name, forwarded_from, message_text,
          message_type, reply_to_message_id, telegram_message_url,
          raw_payload_path, raw_payload_json, ingested_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
        ON CONFLICT (source_channel, telegram_message_id) DO UPDATE SET
          schema_version = EXCLUDED.schema_version,
          telegram_chat_id = EXCLUDED.telegram_chat_id,
          telegram_message_date = EXCLUDED.telegram_message_date,
          sender_name = EXCLUDED.sender_name,
          forwarded_from = EXCLUDED.forwarded_from,
          message_text = EXCLUDED.message_text,
          message_type = EXCLUDED.message_type,
          reply_to_message_id = EXCLUDED.reply_to_message_id,
          telegram_message_url = EXCLUDED.telegram_message_url,
          raw_payload_path = EXCLUDED.raw_payload_path,
          raw_payload_json = EXCLUDED.raw_payload_json,
          ingested_at = EXCLUDED.ingested_at,
          updated_at = now()
        RETURNING id
      `,
      [
        input.schema_version,
        input.source_channel,
        input.message.telegram_chat_id,
        input.message.telegram_message_id,
        input.message.telegram_message_date,
        input.message.sender_name,
        input.message.forwarded_from,
        input.message.message_text,
        input.message.message_type,
        input.message.reply_to_message_id,
        input.message.telegram_message_url,
        input.message.raw_payload_path,
        serializeForPg(input.message.raw_payload, 'raw_payload_json'),
        input.message.ingested_at,
      ],
    )
    const messageId = messageResult.rows[0].id

    const existingAttachment = await client.query<{ id: string }>(
      `
        SELECT id
        FROM telegram_attachments
        WHERE ($1::text IS NOT NULL AND telegram_file_id = $1)
           OR file_hash = $2
        ORDER BY CASE WHEN telegram_file_id = $1 THEN 0 ELSE 1 END
        LIMIT 1
        FOR UPDATE
      `,
      [input.attachment.telegram_file_id, input.attachment.attachment_hash],
    )

    let attachmentId: string
    if (existingAttachment.rowCount) {
      attachmentId = existingAttachment.rows[0].id
      await client.query(
        `
          UPDATE telegram_attachments
          SET telegram_file_id = COALESCE(telegram_file_id, $2),
              file_hash = $3,
              attachment_name = $4,
              attachment_path = $5,
              attachment_mime_type = $6,
              attachment_size_bytes = $7,
              updated_at = now()
          WHERE id = $1
        `,
        [
          attachmentId,
          input.attachment.telegram_file_id,
          input.attachment.attachment_hash,
          input.attachment.attachment_name,
          input.attachment.attachment_path,
          input.attachment.attachment_mime_type,
          input.attachment.attachment_size_bytes,
        ],
      )
    } else {
      const attachmentResult = await client.query<{ id: string }>(
        `
          INSERT INTO telegram_attachments (
            telegram_file_id, file_hash, attachment_name, attachment_path,
            attachment_mime_type, attachment_size_bytes
          )
          VALUES ($1, $2, $3, $4, $5, $6)
          RETURNING id
        `,
        [
          input.attachment.telegram_file_id,
          input.attachment.attachment_hash,
          input.attachment.attachment_name,
          input.attachment.attachment_path,
          input.attachment.attachment_mime_type,
          input.attachment.attachment_size_bytes,
        ],
      )
      attachmentId = attachmentResult.rows[0].id
    }

    await client.query(
      `
        INSERT INTO telegram_message_attachments (message_id, attachment_id, caption)
        VALUES ($1, $2, $3)
        ON CONFLICT (message_id, attachment_id) DO UPDATE SET
          caption = EXCLUDED.caption
      `,
      [messageId, attachmentId, input.message.message_text],
    )

    const runResult = await client.query<{ id: string }>(
      `
        INSERT INTO processing_runs (
          attachment_id, run_type, pipeline_version, pipeline_mode,
          processing_status, completed_at, metadata
        )
        VALUES ($1, 'telegram_adapter', $2, $3, 'adapted', now(), $4)
        ON CONFLICT (attachment_id, run_type, pipeline_version) DO UPDATE SET
          pipeline_mode = EXCLUDED.pipeline_mode,
          processing_status = 'adapted',
          completed_at = now(),
          error_message = NULL,
          metadata = EXCLUDED.metadata,
          updated_at = now()
        RETURNING id
      `,
      [
        attachmentId,
        input.pipeline_version,
        input.pipeline_mode,
        serializeForPg({
          schema_version: input.schema_version,
          source_channel: input.source_channel,
          telegram_message_id: input.message.telegram_message_id,
        }, 'metadata'),
      ],
    )
    const processingRunId = runResult.rows[0].id

    const queueResult = await client.query<ContentIngestionItem>(
      `
        INSERT INTO content_ingestion_queue (
          source_channel, source_message_id, sender_label, media_type, file_name,
          file_hash, file_size_bytes, message_timestamp, storage_path, source_url,
          processing_status, raw_payload_json, error_message
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'queued', $11, NULL)
        ON CONFLICT (source_channel, source_message_id) DO UPDATE SET
          sender_label = EXCLUDED.sender_label,
          media_type = EXCLUDED.media_type,
          file_name = EXCLUDED.file_name,
          file_hash = EXCLUDED.file_hash,
          file_size_bytes = EXCLUDED.file_size_bytes,
          message_timestamp = EXCLUDED.message_timestamp,
          storage_path = EXCLUDED.storage_path,
          source_url = EXCLUDED.source_url,
          raw_payload_json = EXCLUDED.raw_payload_json,
          error_message = NULL,
          updated_at = now()
        RETURNING *
      `,
      [
        input.source_channel,
        input.message.telegram_message_id,
        input.message.sender_name,
        input.attachment.attachment_mime_type,
        input.attachment.attachment_name,
        input.attachment.attachment_hash,
        input.attachment.attachment_size_bytes,
        input.message.telegram_message_date,
        input.attachment.attachment_path,
        input.message.telegram_message_url,
        serializeForPg(input.message.raw_payload, 'raw_payload_json'),
      ],
    )

    await client.query('COMMIT')
    return {
      item: normalizeIngestionRow(queueResult.rows[0]),
      message_id: messageId,
      attachment_id: attachmentId,
      processing_run_id: processingRunId,
    }
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export async function getContentIngestionQueue(limit = 50): Promise<ContentIngestionItem[]> {
  const result = await db.query<ContentIngestionItem>(
    `SELECT *
     FROM content_ingestion_queue
     ORDER BY
       CASE processing_status
         WHEN 'failed' THEN 0
         WHEN 'review' THEN 1
         WHEN 'queued' THEN 2
         WHEN 'parsed' THEN 3
         WHEN 'drafted' THEN 4
         WHEN 'published' THEN 5
         ELSE 6
       END,
       updated_at DESC
     LIMIT $1`,
    [limit],
  )
  return result.rows.map(normalizeIngestionRow)
}

export async function getAdminContentOpsSnapshot(): Promise<AdminContentOpsSnapshot> {
  const [ingestionQueue, parsedKnowledgeEntries, draftArticles, reviewQueue, stats] = await Promise.all([
    getContentIngestionQueue(40),
    listSeoContent({
      types: ['market_brief', 'commodity_update', 'intelligence_article'],
      limit: 20,
      published: false,
      review_status: 'draft',
      orderBy: 'updated_at',
    }),
    listSeoContent({
      types: ['market_brief', 'commodity_update', 'intelligence_article'],
      limit: 20,
      review_status: 'draft',
      distribution_status: 'draft',
      orderBy: 'updated_at',
    }),
    listSeoContent({
      types: ['market_brief', 'commodity_update', 'intelligence_article'],
      limit: 20,
      review_status: 'reviewed',
      orderBy: 'updated_at',
    }),
    getIntelligenceStats(),
  ])

  return {
    ingestionQueue,
    parsedKnowledgeEntries,
    draftArticles,
    reviewQueue,
    stats,
  }
}

export async function listPublishedIntelligenceContent(filters: {
  commodity?: IntelligenceCommoditySlug
  content_subtype?: string
  region?: string
  limit?: number
  offset?: number
} = {}): Promise<SeoContent[]> {
  return listSeoContent({
    types: ['market_brief', 'commodity_update', 'intelligence_article'],
    published: true,
    internal_only: false,
    commodity: filters.commodity,
    content_subtype: filters.content_subtype,
    region: filters.region,
    limit: filters.limit ?? 30,
    offset: filters.offset ?? 0,
    orderBy: 'source_published_at',
  })
}

export async function getPublishedIntelligenceByCommodity(commodity: IntelligenceCommoditySlug, limit = 30): Promise<SeoContent[]> {
  return listPublishedIntelligenceContent({ commodity, limit })
}

export async function upsertIntelligenceDraft(input: {
  slug?: string
  title: string
  content_type: string
  commodity?: string | null
  subcommodity?: string | null
  region?: string | null
  content_subtype?: string | null
  source_channel?: string | null
  source_message_id?: string | null
  source_file_hash?: string | null
  source_file_name?: string | null
  source_published_at?: string | null
  parser_confidence?: number | null
  review_status?: string | null
  distribution_status?: string | null
  language_variants?: LanguageVariants | null
  source_document_json?: SourceDocumentMeta | null
  verified_facts?: SeoFact[]
  source_urls?: string[]
  risk_types?: string[]
  entities?: string[]
  industry_focus?: string | null
  source_level?: string
  source_kind?: string
  narrative?: string | null
  meta_description?: string | null
  meta_keywords?: string[] | null
  faq?: SeoFaqItem[] | null
  structured_data?: Record<string, unknown> | null
  key_facts?: string[] | null
  why_it_matters?: string | null
  legal_disclaimer?: string
  published?: boolean
  internal_only?: boolean
  year?: number | null
}): Promise<SeoContent> {
  const contentType = isIntelligenceContentType(input.content_type) ? input.content_type : 'intelligence_article'
  const normalizedCommodity = ensureCommoditySlug(input.commodity) ?? null
  const slug = input.slug ?? buildSeoSlug(input.title, normalizedCommodity ?? 'intelligence')
  const reviewStatus = REVIEW_STATUS.includes((input.review_status ?? 'draft') as ReviewStatus)
    ? (input.review_status as ReviewStatus)
    : 'draft'
  const distributionStatus = DISTRIBUTION_STATUS.includes((input.distribution_status ?? 'draft') as DistributionStatus)
    ? (input.distribution_status as DistributionStatus)
    : 'draft'

  return upsertSeoContent({
    slug,
    title: input.title,
    content_type: contentType,
    commodity: normalizedCommodity,
    subcommodity: input.subcommodity ?? null,
    region: input.region ?? null,
    content_subtype: input.content_subtype ?? null,
    source_channel: input.source_channel ?? null,
    source_message_id: input.source_message_id ?? null,
    source_file_hash: input.source_file_hash ?? null,
    source_file_name: input.source_file_name ?? null,
    source_published_at: input.source_published_at ? new Date(input.source_published_at) : null,
    parser_confidence: input.parser_confidence ?? null,
    review_status: reviewStatus,
    distribution_status: distributionStatus,
    language_variants: input.language_variants ?? null,
    source_document_json: input.source_document_json ?? null,
    verified_facts: input.verified_facts ?? [],
    source_urls: input.source_urls ?? [],
    risk_types: input.risk_types ?? [],
    entities: input.entities ?? [],
    industry_focus: input.industry_focus ?? null,
    source_level: input.source_level ?? 'telegram',
    source_kind: input.source_kind ?? 'telegram_attachment',
    narrative: input.narrative ?? null,
    meta_description: input.meta_description ?? null,
    meta_keywords: input.meta_keywords ?? null,
    faq: input.faq ?? null,
    structured_data: input.structured_data ?? null,
    key_facts: input.key_facts ?? null,
    why_it_matters: input.why_it_matters ?? null,
    legal_disclaimer:
      input.legal_disclaimer ??
      'ETI provides structured market intelligence derived from external source documents. Public pages summarize source materials and do not reproduce full original files.',
    published: input.published ?? false,
    internal_only: input.internal_only ?? false,
    year: input.year ?? null,
  })
}
