import { NextRequest, NextResponse } from 'next/server'
import { inputHost, looksLikeContact } from '@/lib/verification'
import { pinyin } from 'pinyin-pro'
import type { SearchResponse } from '@/lib/types'
import { searchEntities } from '@/lib/server/repository'
import { auth } from '@/auth'
import { consumeQuota } from '@/lib/server/quota'

export const runtime = 'nodejs'

/**
 * If the user's query contains CJK characters, auto-convert to pinyin.
 * 张伟 → "zhang wei", 青岛迪昊能源 → "qing dao di hao neng yuan"
 *
 * Coverage: person names work reliably. Company names work only when the
 * stored English name is pinyin-romanized (not translated). No false positives —
 * if the pinyin doesn't match anything, zero results is the correct behavior.
 */
function normalizeQueryForSearch(raw: string): string {
  const trimmed = raw.trim()
  if (/[\u4e00-\u9fff\u3400-\u4dbf]/.test(trimmed)) {
    return pinyin(trimmed, { toneType: 'none', separator: ' ' })
  }
  return trimmed
}

export async function GET(request: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json(
      { results: [], query: '', total: 0, error: 'Authentication required.' } as SearchResponse & { error: string },
      { status: 401 }
    )
  }
  const { searchParams } = new URL(request.url)
  const raw = searchParams.get('q') ?? ''
  const rawQuery = inputHost(raw) ?? (looksLikeContact(raw) ? '' : raw)
  if (looksLikeContact(raw)) {
    return NextResponse.json<SearchResponse>({ results: [], query: rawQuery, total: 0 },
      { headers: { 'Cache-Control':'private, no-store' } })
  }
  const query = normalizeQueryForSearch(rawQuery)
  const entityType = searchParams.get('type') ?? undefined

  if (!query || query.length < 3) {
    return NextResponse.json<SearchResponse>(
      { results: [], query: rawQuery, total: 0 },
      { status: 200 }
    )
  }

  const quota = await consumeQuota(session.user.id, session.user.plan ?? 'free', undefined, query)
  if (quota.verificationRequired) {
    return NextResponse.json<SearchResponse & { error: string }>(
      { results: [], query: rawQuery, total: 0, error: 'Email verification required.' },
      { status: 403 }
    )
  }
  if (quota.blocked) {
    return NextResponse.json<SearchResponse & { error: string }>(
      { results: [], query: rawQuery, total: 0, error: 'Monthly query limit reached.' },
      { status: 429 }
    )
  }

  try {
    const results = await searchEntities(query, entityType)

    return NextResponse.json<SearchResponse>(
      { results, query: rawQuery, total: results.length },
      {
        status: 200,
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    )
  } catch (err) {
    console.error('[search]', err)
    return NextResponse.json<SearchResponse>(
      { results: [], query: rawQuery, total: 0, error: 'Search unavailable' } as SearchResponse & { error: string },
      { status: 200 }
    )
  }
}
