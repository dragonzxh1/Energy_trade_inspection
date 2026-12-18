import { publicEntityForPage } from '@/lib/server/public-entity-page'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/auth'

// Resolve the session and the entity before loading.tsx starts streaming a 200 response.
export default async function Layout({ params, children }: {
  params: Promise<{ id: string }>
  children: React.ReactNode
}) {
  const [{ id }, session] = await Promise.all([params, auth()])
  if (!session?.user) {
    redirect('/sign-in?callbackUrl=' + encodeURIComponent('/terminal/' + encodeURIComponent(id)))
  }
  const entity = await publicEntityForPage(id)
  if (entity?.type !== 'terminal') notFound()
  return children
}
