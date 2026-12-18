import {readFile,mkdir,writeFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {isIP} from 'node:net'

const sources={
  'OAI-SearchBot':'https://openai.com/searchbot.json',
  'GPTBot':'https://openai.com/gptbot.json',
  'ChatGPT-User':'https://openai.com/chatgpt-user.json',
  'bingbot':'https://www.bing.com/toolbox/bingbot.json',
  'Googlebot':'https://developers.google.com/crawling/ipranges/common-crawlers.json',
  'PerplexityBot':'https://www.perplexity.ai/perplexitybot.json',
  'Perplexity-User':'https://www.perplexity.ai/perplexity-user.json',
}
const root='reports/geo-free/crawl'
const date=ms=>new Date(ms+28800000).toISOString().slice(0,10)
const now=Date.now()
const start=date(now-86400000)+'T00:00:00+08:00'
const end=date(now)+'T00:00:00+08:00'
const day=start.slice(0,10)
await mkdir(root,{recursive:true})
const ranges={}, rangeStatus={}
await Promise.all(Object.entries(sources).map(async ([name,url])=>{
  try {
    const r = await fetch(url,{signal:AbortSignal.timeout(15000),redirect:'error'})
    if (!r.ok) throw Error()
    const nets=(await r.json()).prefixes.map(p=>p.ipv4Prefix??p.ipv6Prefix)
    if (!nets.length || nets.length>10000 || !nets.every(n=>{
      const [addr,bits,extra]=n.split('/')
      const type=isIP(addr)
      return type && extra===undefined && /^\d{1,3}$/.test(bits) && Number(bits)>0 && Number(bits)<=(type===4?32:128)
    })) throw Error()
    ranges[name]=nets
    rangeStatus[name]=nets.length
  } catch {
    ranges[name]=[]
    rangeStatus[name]='unverified'
  }
}))
const code=await readFile(new URL('geo-crawler-log.py',import.meta.url),'utf8')
const cfg=JSON.stringify({start,end,ranges})
// Supply CIDRs as data, never executable source. The remote process does not persist anything.
const input='import io, sys, base64\nsys.stdin=io.StringIO(base64.b64decode("'+Buffer.from(cfg).toString('base64')+'").decode())\n'+code
// The production SSH target can be overridden with ETI_GEO_LOG_HOST.
const logHost=process.env.ETI_GEO_LOG_HOST||'ubuntu@43.157.213.212'
const result=spawnSync('ssh',['-o','BatchMode=yes','-o','ConnectTimeout=12','-o','StrictHostKeyChecking=yes',
  logHost,'python3 -B -'],{input,encoding:'utf8',windowsHide:true,timeout:90000})
if(result.status!==0){
  const why=result.error?.code ?? ('status '+result.status+(result.signal?' '+result.signal:''))
  throw Error('ETI log read failed, no zero inferred ('+why+')')
}
const stats=JSON.parse(result.stdout)
if (Date.parse(stats.start)!==Date.parse(start) || Date.parse(stats.endExclusive)!==Date.parse(end)) throw Error('Unexpected log window')
const complete=Date.parse(stats.firstLog)<=Date.parse(start)&&Date.parse(stats.lastLog)>=Date.parse(end)
const report={...stats,complete,rangeStatus,generatedAt:new Date().toISOString()}
await writeFile(root+'/'+day+'.json',JSON.stringify(report,null,2)+'\n')
console.log(day, {complete,rangeStatus,groups:stats.rows.length})
