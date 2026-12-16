import { Link, Text, View } from '@react-pdf/renderer'
import { noticeLabels, noticePath, utcStamp, type IndustryResult } from '@/lib/verification'
import { site } from '@/lib/public-site'

/** Stored evidence is rendered verbatim as of the check. Only the ETI link resolves live. */
export function IndustrySnapshot({ result, title }: { result?: IndustryResult, title: string }) {
  if (!result) return null
  const heading = result.conflict ? 'Conflicting records - verify' : {
    domain_match:'Exact reported domain - pause and verify', review:'Possible name match - verify identity',
    incomplete:'Check incomplete', invalid:'Invalid input', clear:'No matching warning in checked records',
  }[result.status]
  return <View style={{ marginTop:6,marginBottom:6,fontSize:9,color:'#26374c',lineHeight:1.45 }}>
    <Text>{title} · {heading}</Text>
    {result.incomplete && <Text>Industry coverage incomplete. Recheck missing or stale lists.</Text>}
    {result.directory && <Text>Operator directory entry. Authorization not verified.</Text>}
    {result.truncated && <Text>Only the top 100 name candidates are included.</Text>}
    {result.feeds?.map(feed=><Text key={feed.kind}>{noticeLabels[feed.kind][0]} · {feed.state} · {utcStamp(feed.synced)}</Text>)}
    {!result.feeds?.length && result.synced && <Text>Oldest list import · {utcStamp(result.synced)}</Text>}
    {result.records?.map(row=><View key={row.key} wrap={false} style={{marginTop:3}}>
      <Text>{noticeLabels[row.kind][0]} · {row.basis==='name' ? 'Name lead' : 'Host'} · {row.label} {row.host} · {utcStamp(row.synced)}</Text>
      <Link src={site+noticePath(row)} style={{ color:'#005d80' }}>Current ETI record · {row.key.slice(0,12)}</Link>
    </View>)}
  </View>
}
