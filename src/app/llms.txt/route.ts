import { llmsIndex } from '@/lib/llms-txt'

export const dynamic = 'force-dynamic'

export function GET() {
  return new Response(llmsIndex(), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=600',
    },
  })
}
