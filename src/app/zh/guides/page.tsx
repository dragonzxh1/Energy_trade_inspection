import GuideIndex, { indexMetadata } from '@/components/guides/GuideIndex'

export const metadata = indexMetadata(true)

export default function Page() {
  return <GuideIndex zh={true} />
}
