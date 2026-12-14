import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { db } from '@/lib/server/db'
import { billingConfig } from '@/lib/server/account'
import { CheckoutConflict, startCheckout } from '@/lib/stripe'

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) return NextResponse.json({ error: 'Authentication required.' }, { status: 401 })
  const plan = (await req.json().catch(() => null))?.plan
  if (plan !== 'starter' && plan !== 'professional') {
    return NextResponse.json({ error: 'Invalid plan.' }, { status: 400 })
  }
  const config = billingConfig()
  if (!config) return NextResponse.json({ error: 'Online checkout is unavailable.' }, { status: 503 })
  if (req.headers.get('origin') !== config.origin || !req.headers.get('content-type')?.startsWith('application/json')) {
    return NextResponse.json({ error: 'Invalid checkout request.' }, { status: 403 })
  }
  try {
    const url = await startCheckout(db, config, session.user.id, plan)
    return NextResponse.json({ url }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof CheckoutConflict) return NextResponse.json({ error: error.message }, { status: 409 })
    console.error('[eti-billing] Checkout verification or creation failed')
    return NextResponse.json({ error: 'Unable to open checkout. Please try again later.' }, { status: 503 })
  }
}
