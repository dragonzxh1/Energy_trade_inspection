import { publicEntityForPage } from '@/lib/server/public-entity-page'
import { notFound, redirect } from 'next/navigation'
import { auth } from '@/auth'

// Resolve the session and the entity before loading.tsx starts streaming a 200 response.
export default async function Layout({ params, children }: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  const [{ slug }, session] = await Promise.all([params, auth()])
  if (!session?.user) {
    redirect('/sign-in?callbackUrl=' + encodeURIComponent('/company/' + encodeURIComponent(slug)))
  }
  const entity = await publicEntityForPage(slug)
  if (entity?.type !== 'company') notFound()
  return children
}
