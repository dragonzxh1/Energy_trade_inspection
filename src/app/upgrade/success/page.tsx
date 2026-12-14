import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { auth } from '@/auth'
import { db } from '@/lib/server/db'
import { billingAccess } from '@/lib/server/account'

export const metadata: Metadata = {
  title: 'Checkout status — Energy Trade Inspection',
  robots: { index: false, follow: false },
}

export default async function UpgradeSuccessPage({
  searchParams,
}: { searchParams: Promise<{ session_id?: string }> }) {
  const session = await auth()
  if (!session?.user?.id) redirect('/sign-in')
  const { session_id } = await searchParams
  const access = await billingAccess(db, session.user.id, session.user.plan)
  if (!session_id || session_id !== access.checkoutId) redirect('/account')
  return (
    <main style={{ minHeight: '70vh', display: 'grid', placeItems: 'center', padding: 'var(--space-4)' }}>
      <div style={{ maxWidth: 440, textAlign: 'center' }}>
        <h1 style={{ fontSize: 24, marginBottom: 'var(--space-4)' }}>
          {access.paid ? 'Your subscription is active' : 'Subscription not confirmed'}
        </h1>
        <p style={{ color: 'var(--text-secondary)', lineHeight: 1.6, marginBottom: 'var(--space-6)' }}>
          {access.paid
            ? 'Your ETI account now includes the features of your paid plan.'
            : 'If you just paid, allow a moment for confirmation and refresh this page. Check your account before starting a new checkout.'}
        </p>
        <Link className="btn-primary" href="/account">View account</Link>
      </div>
    </main>
  )
}
