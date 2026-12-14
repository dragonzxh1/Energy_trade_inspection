// Read-only readiness check. No legacy variables, customers, subscriptions or payments.
import { billingConfig } from '../src/lib/server/account.ts'
import { verifyCatalog } from '../src/lib/stripe.ts'

const config = billingConfig()
if (!config) {
  console.error('ETI checkout disabled or misconfigured. No Stripe requests sent.')
  process.exitCode = 1
} else {
  try {
    await verifyCatalog(config)
    console.log('Verified ETI ' + (config.live ? 'live' : 'sandbox') +
      ' account, portal and monthly USD prices. Webhook delivery still requires end-to-end verification.')
  } catch {
    console.error('ETI billing preflight failed. Check the dedicated account, mode, key permissions, portal and price metadata.')
    process.exitCode = 1
  }
}
