import { Catalog, noticeMetadata, type PageProps } from '@/components/notices/Catalog'

export const dynamic = 'force-dynamic'
export const generateMetadata = (props: PageProps) => noticeMetadata(props, false)

export default function Page(props: PageProps) {
  return <Catalog {...props} zh={false} />
}
