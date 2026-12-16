import GuideIndex, { indexMetadata } from '@/components/guides/GuideIndex'

export const metadata = indexMetadata(false)

export default function Page() {
  return <GuideIndex zh={false} />
}
