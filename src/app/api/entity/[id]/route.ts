import { NextRequest, NextResponse } from 'next/server'
import type { ApiResponse, Company, Terminal, Vessel } from '@/lib/types'
import { getEntityByKey } from '@/lib/server/repository'
import { auth } from '@/auth'
import { consumeQuota } from '@/lib/server/quota'

export const runtime = 'nodejs'

interface RouteParams {
  params: Promise<{ id: string }>
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json<ApiResponse<null>>(
      { data: null, statusCode: 401, error: 'Authentication required.' },
      { status: 401 }
    )
  }
  const { id } = await params

  try {
    const entity = await getEntityByKey(id)

    if (!entity) {
      return NextResponse.json<ApiResponse<null>>(
        { data: null, statusCode: 404, error: 'Entity not found' },
        { status: 404 }
      )
    }

    // Count the lookup only after the entity exists, so a bad id costs nothing.
    const quota = await consumeQuota(session.user.id, session.user.plan ?? 'free', id, id)
    if (quota.verificationRequired) {
      return NextResponse.json<ApiResponse<null>>(
        { data: null, statusCode: 403, error: 'Email verification required.' },
        { status: 403 }
      )
    }
    if (quota.blocked) {
      return NextResponse.json<ApiResponse<null>>(
        { data: null, statusCode: 429, error: 'Monthly query limit reached.' },
        { status: 429 }
      )
    }

    return NextResponse.json<ApiResponse<Company | Vessel | Terminal>>(
      { data: entity, statusCode: 200 },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    )
  } catch (err) {
    console.error('[entity]', err)
    return NextResponse.json<ApiResponse<null>>(
      { data: null, statusCode: 500, error: 'Internal server error' },
      { status: 500 }
    )
  }
}


