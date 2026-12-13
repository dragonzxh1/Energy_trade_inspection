import { sitemapPart } from '@/lib/server/public-sitemaps'

export const dynamic = 'force-dynamic'
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  return sitemapPart((await params).file)
}
