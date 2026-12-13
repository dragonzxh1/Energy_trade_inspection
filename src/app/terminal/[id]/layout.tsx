import { publicEntityForPage } from '@/lib/server/public-entity-page'
import { notFound } from 'next/navigation'

// Resolve before loading.tsx starts streaming a 200 response.
export default async function Layout({ params, children }: {
  params: Promise<{ id: string }>
  children: React.ReactNode
}) {
  const entity = await publicEntityForPage((await params).id)
  if (entity?.type !== 'terminal') notFound()
  return children
}
