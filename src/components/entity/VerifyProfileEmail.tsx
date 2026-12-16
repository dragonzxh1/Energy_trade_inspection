import Header from '@/components/layout/Header'
import Link from 'next/link'

export default function VerifyProfileEmail() {
  return <>
    <Header />
    <main style={{maxWidth:680,margin:'4rem auto',padding:'var(--space-5)'}}>
      <h1>Verify your email to open this profile</h1>
      <p>Open the verification link sent to your account, then reload this page. This visit did not use your query quota.</p>
      <Link href="/blacklist/storage">Browse public industry notices</Link>
    </main>
  </>
}
