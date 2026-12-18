'use client'

import { useState } from 'react'

interface CheckoutButtonProps {
  plan: 'starter' | 'professional'
  available: boolean
  highlighted?: boolean
  children: React.ReactNode
}

// When online checkout is not open, the button still has to lead somewhere a buyer
// can act on. An inert control reads as a discontinued product, which is worse for
// both a buyer and a retrieval engine than a clear request path.
export default function CheckoutButton({ plan, available, highlighted, children }: CheckoutButtonProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleClick() {
    if (loading) return
    if (!available) {
      window.location.assign('mailto:sales@energytradeinspection.com?subject=' +
        encodeURIComponent(`ETI Verify — ${plan === 'starter' ? 'Starter' : 'Professional'} plan request`) +
        '&body=' + encodeURIComponent(`I would like to start the ${plan === 'starter' ? 'Starter' : 'Professional'} plan.\n\nCompany:\nTrading volume:\n`))
      return
    }
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/stripe/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plan }),
      })
      if (res.status === 401) {
        window.location.assign('/sign-in')
        return
      }
      const data = await res.json()
      if (!res.ok || !data.url) {
        setError(data.error ?? 'Unable to open checkout. Try again later.')
        return
      }
      window.location.assign(data.url)
    } catch {
      setError('Could not connect. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        disabled={loading}
        style={{
          display: 'block', width: '100%', textAlign: 'center',
          padding: 'var(--space-3) var(--space-4)', borderRadius: '8px',
          fontSize: '14px', fontWeight: 500, fontFamily: 'inherit',
          cursor: loading ? 'wait' : 'pointer',
          backgroundColor: highlighted ? 'var(--accent-primary)' : 'transparent',
          color: highlighted ? '#fff' : 'var(--accent-primary)',
          border: '1px solid var(--accent-primary)',
        }}
      >
        {loading ? 'Opening checkout…' : children}
      </button>
      {error && <p role="alert" style={{ fontSize: 13, lineHeight: 1.5 }}>{error}</p>}
    </>
  )
}
