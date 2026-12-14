import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/server/db'
import { billingConfig } from '@/lib/server/account'
import { applyWebhook, WebhookSignatureError } from '@/lib/stripe'

export async function POST(req: NextRequest) {
  const config = billingConfig()
  if (!config) return NextResponse.json({ error: 'Billing disabled.' }, { status: 503 })
  try {
    await applyWebhook(db, config, await req.text(), req.headers.get('stripe-signature') ?? '')
    return NextResponse.json({ received: true })
  } catch (error) {
    if (error instanceof WebhookSignatureError) {
      return NextResponse.json({ error: 'Invalid signature.' }, { status: 400 })
    }
    console.error('[eti-billing] Webhook reconciliation failed. Awaiting retry.')
    return NextResponse.json({ error: 'Reconciliation failed.' }, { status: 503 })
  }
}
