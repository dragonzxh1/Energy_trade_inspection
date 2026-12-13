import { guideMetadata, GuidePage } from '@/components/guides/GuidePage'

type Props = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: Props) {
  return guideMetadata('/guides/' + (await params).slug, false)
}

export default async function Page({ params }: Props) {
  return <GuidePage path={'/guides/' + (await params).slug} zh={false} />
}
