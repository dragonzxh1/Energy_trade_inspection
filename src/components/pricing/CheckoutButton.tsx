'use client'

import { useState } from 'react'

interface CheckoutButtonProps {
  plan: 'starter' | 'professional'
  available: boolean
  highlighted?: boolean
  children: React.ReactNode
}

export default function CheckoutButton({ plan, available, highlighted, children }: CheckoutButtonProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleClick() {
    if (loading || !available) return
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
        disabled={!available || loading}
        style={{
          display: 'block', width: '100%', textAlign: 'center',
          padding: 'var(--space-3) var(--space-4)', borderRadius: '8px',
          fontSize: '14px', fontWeight: 500, fontFamily: 'inherit',
          cursor: !available || loading ? 'not-allowed' : 'pointer',
          backgroundColor: highlighted && available ? 'var(--accent-primary)' : 'transparent',
          color: !available ? 'var(--text-secondary)' : highlighted ? '#fff' : 'var(--accent-primary)',
          border: '1px solid ' + (available ? 'var(--accent-primary)' : 'var(--border-subtle)'),
        }}
      >
        {!available ? 'Checkout unavailable' : loading ? 'Opening checkout…' : children}
      </button>
      {error && <p role="alert" style={{ fontSize: 13, lineHeight: 1.5 }}>{error}</p>}
    </>
  )
}
