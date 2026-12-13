import { guideMetadata, GuidePage } from '@/components/guides/GuidePage'

type Props = { params: Promise<{ slug: string[] }> }

export async function generateMetadata({ params }: Props) {
  return guideMetadata('/' + (await params).slug.join('/'), true)
}

export default async function Page({ params }: Props) {
  return <GuidePage path={'/' + (await params).slug.join('/')} zh={true} />
}
