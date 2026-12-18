// Standalone local job. Only the explicitly confirmed primary key can be used.
import {mkdir,readFile,writeFile,readdir} from 'node:fs/promises'
import {parseEnv} from 'node:util'
import {createHash} from 'node:crypto'
import {budget,candidates,publicQuestions,searchBody} from './lib/geo-free.mjs'
import {setTimeout as delay} from 'node:timers/promises'

const root = 'reports/geo-free'
const file = async path => JSON.parse(await readFile(path,'utf8'))
const save = (path,data) => writeFile(path,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
const fingerprint = s => createHash('sha256').update(s).digest('hex')
const day = new Date(Date.now()+8*3600000).toISOString().slice(0,10)
const month = day.slice(0,7)
const ledger = root+'/tavily/'+month
const dir = ledger+'/'+day
const config = root+'/confirmed-free.json'
const questions = await readFile(new URL('../data/energy-evidence/discovery.json',import.meta.url),'utf8')
let key = ''

async function request(body) {
  const res = await fetch('https://api.tavily.com/'+(body?'search':'usage'),{
    method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(25000),
    headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Cache-Control':'no-cache'},
    body:body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw Error('Tavily '+(body?'search':'usage')+' HTTP '+res.status)
  return res.json()
}

function totals(snapshot) {
  const {plan_usage,plan_limit,paygo_usage,search_usage} = snapshot.account
  return {used:plan_usage,remaining:plan_limit-plan_usage,paygo:paygo_usage,search:search_usage}
}

async function run(cmd) {
  try { key = parseEnv(await readFile('.env.local','utf8')).TAVILY_API_KEY?.trim() ?? '' } catch { key = '' }
  if (!/^tvly-[a-zA-Z0-9_-]+$/.test(key)) throw Error('Missing primary key')
  if (!['confirm-paygo-off','pilot','daily','usage'].includes(cmd)) throw Error('Unknown command')
  await mkdir(dir,{recursive:true})
  const files = await readdir(dir)
  if (cmd === 'daily' && files.includes('summary.json')) return console.log(day,'already complete')
  if (cmd === 'pilot' && files.some(name=>name.endsWith('.reserved'))) throw Error('Pilot already attempted')
  const start = await request()
  console.log('Account before',totals(start))
  if (cmd === 'usage') return
  const binding = {primary:fingerprint(key),prompts:fingerprint(questions)}
  if (cmd === 'confirm-paygo-off') {
    const status = budget(start,0,true)
    if (status !== 'ok') throw Error(status)
    await save(config,{...binding,confirmed:day})
    return
  }
  const authorized = await file(config)
  if (authorized.primary !== binding.primary || authorized.prompts !== binding.prompts)
    throw Error('Account or public question list changed')
  const full = new Date(day).getUTCDay() === 4
  const queue = publicQuestions(JSON.parse(questions),full)
  let highestEstimate = 0
  const history = []
  // A usage total may lag behind the last searches. Keep a second, local high-water mark.
  for (const sub of await readdir(ledger)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(sub)) continue
    const names = (await readdir(ledger+'/'+sub)).filter(f=>f.endsWith('.reserved'))
    for (const name of names) history.push(await file(ledger+'/'+sub+'/'+name))
  }
  for (const entry of history.sort((a,b)=>a.at.localeCompare(b.at))) {
    highestEstimate = Math.max(highestEstimate,entry.before.used) + 1
  }
  const report = {day,full,before:totals(start),questions:[],missing:[]}
  let snapshot = start, batch = 0
  for (const job of queue) {
    const id = job.id+'-'+job.language
    const path = dir+'/'+id
    const existing = await readdir(dir)
    if (existing.includes(id+'.json')) { report.questions.push(await file(path+'.json')); continue }
    if (existing.includes(id+'.reserved')) throw Error('Unconfirmed prior request '+id+'; stopped without retry')
    // Avoid throttling /usage. Charge the local ledger before every search, even if the remote count lags.
    if (batch === 5) { snapshot = await request(); batch = 0 }
    const status = budget(snapshot,highestEstimate,true)
    if (status !== 'ok') throw Error(status)
    if (snapshot.key.limit !== null && snapshot.key.usage + batch >= snapshot.key.limit) throw Error('key-limit')
    highestEstimate = Math.max(highestEstimate,snapshot.account.plan_usage)+1
    await save(path+'.reserved',{id,at:new Date().toISOString(),before:totals(snapshot),estimate:highestEstimate})
    const result = candidates(await request(searchBody(job.question)))
    const response = {id,at:new Date().toISOString(),...result}
    await save(path+'.json',response)
    report.questions.push(response)
    batch++
    await delay(7000)
    if (cmd === 'pilot') break
  }
  const end = await request()
  report.after = totals(end)
  report.conservativeUsed = Math.max(highestEstimate,end.account.plan_usage)
  report.hitIds = report.questions.filter(j=>j.eti.length).map(j=>j.id)
  report.planned = queue.length
  report.missing = queue.map(q=>q.id+'-'+q.language).filter(id=>!report.questions.some(j=>j.id===id))
  console.log({sample:report.questions.length,planned:queue.length,hits:report.hitIds,after:report.after})
  if (report.after.paygo !== 0 || report.after.used>400) throw Error('Account usage guard')
  if (cmd === 'daily' && !(await readdir(dir)).includes('summary.json')) await save(dir+'/summary.json',report)
}
run(process.argv[2]).catch(e => {console.error(e instanceof SyntaxError?'Invalid input. Stopped.':e.message);process.exitCode=1})
