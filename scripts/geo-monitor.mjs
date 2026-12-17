import {mkdir,readFile,writeFile,readdir,access,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {benchmark,audit} from './lib/energy-benchmark.mjs'
import {plan,reviewTemplate,summarize,compare} from './lib/geo-monitor.mjs'
import {credentials,collectOne} from './lib/geo-providers.mjs'
import {digest} from './lib/energy-sources.mjs'

const read = async file => JSON.parse(await readFile(file,'utf8'))
const save = (file,data) => writeFile(file,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600})
function folder(name) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,64}$/.test(name ?? '')) throw Error('Use a short unique round name')
  return join('reports','geo',name)
}
const filename = job => [job.provider,job.model,job.id,job.language].join('_')+'.json'
async function main([command,round,...args]) {
  const dir = folder(round)
  const data = await benchmark()
  const testDigest = audit(data).discoveryDigest
  const jobsFor = settings => {
    if (settings.testDigest !== testDigest) throw Error('Prompt or evidence benchmark changed')
    return plan(data.discovery,testDigest,settings.platforms,settings.full)
  }
  if (command === 'init') {
    const settings = {testDigest,platforms:args.filter(a => a !== '--full'),full:args.includes('--full')}
    const jobs = jobsFor(settings)
    if (new Set(jobs.map(j => filename(j).toLowerCase())).size !== jobs.length) throw Error('Duplicate output path')
    await mkdir(join('reports','geo'),{recursive:true})
    await mkdir(dir)
    await mkdir(join(dir,'answers'))
    await mkdir(join(dir,'receipts'))
    await save(join(dir,'plan.json'),settings)
    for (const job of jobs.filter(j => j.provider === 'manual')) {
      await save(join(dir,'answers',filename(job)),{job,search:'unattempted',date:'',answer:'',citations:[],partial:true,review:reviewTemplate()})
    }
    console.log(dir, jobs.length,'planned, no requests sent')
    return
  }
  if (command === 'collect') {
    const limit = Number(args[1])
    if (args.length !== 2 || args[0] !== '--limit' || !Number.isInteger(limit) || limit < 1 || limit > 84)
      throw Error('Set an explicit request limit from 1 to 84')
    const jobs = jobsFor(await read(join(dir,'plan.json')))
    let requests = 0, failed = 0
    for (const job of jobs) {
      if (job.provider === 'manual' || requests >= limit) continue
      const key = process.env[credentials[job.provider]]
      if (!key) continue
      const file = join(dir,'answers',filename(job))
      // Reserve first. Interrupted calls must be investigated before paying for a retry.
      try { await access(file); continue } catch (e) { if (e.code !== 'ENOENT') throw e }
      try { await save(file+'.pending',{job}) } catch (e) { if (e.code === 'EEXIST') continue; throw e }
      const date = new Date().toISOString().slice(0,10)
      requests++
      const response = await collectOne(job,key)
      const observation = {job,date,...response}
      await save(join(dir,'receipts',filename(job)),observation)
      await save(file,{...observation,review:reviewTemplate()})
      await unlink(file+'.pending')
      if (response.search === 'error') failed++
      console.log(filename(job),response.search,response.reason ?? '')
    }
    console.log({requests,failed,missingKeys:[...new Set(jobs.filter(j => j.provider !== 'manual' && !process.env[credentials[j.provider]]).map(j => credentials[j.provider]))]})
    if (failed || jobs.some(j => j.provider !== 'manual' && !process.env[credentials[j.provider]])) process.exitCode=1
    return
  }
  if (command !== 'report' || args.length > 1) throw Error('Use init ROUND provider:model ... [--full] | collect ROUND --limit N | report ROUND [PREVIOUS]')
  async function report(name) {
    const root = folder(name)
    const jobs = jobsFor(await read(join(root,'plan.json')))
    const paths = await readdir(join(root,'answers'))
    const answers = []
    const interrupted = []
    for (const file of paths) {
      if (file.endsWith('.pending') && !paths.includes(file.slice(0,-8))) interrupted.push(file)
      if (!file.endsWith('.json')) continue
      const record = await read(join(root,'answers',file))
      if (file !== filename(record.job)) throw Error('Observation filename mismatch')
      if (record.job.provider !== 'manual') {
        const {review,...observation} = record
        if (digest(observation) !== digest(await read(join(root,'receipts',file))))
          throw Error('Answer differs from capture. Edit review fields only.')
      }
      if (record.search !== 'unattempted') answers.push(record)
    }
    return {round:name,testDigest,interrupted,groups:summarize(name,jobs,answers,data.discovery)}
  }
  const output = await report(round)
  if (args[0]) output.comparison = compare(output,await report(args[0]))
  console.log(JSON.stringify(output,null,2))
}
main(process.argv.slice(2)).catch(e=>{console.error(e.message);process.exitCode=1})
