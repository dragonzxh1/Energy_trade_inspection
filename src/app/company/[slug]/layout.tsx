import { publicEntityForPage } from '@/lib/server/public-entity-page'
import { notFound } from 'next/navigation'

// Resolve before loading.tsx starts streaming a 200 response.
export default async function Layout({ params, children }: {
  params: Promise<{ slug: string }>
  children: React.ReactNode
}) {
  const entity = await publicEntityForPage((await params).slug)
  if (entity?.type !== 'company') notFound()
  return children
}
