import { publisher } from './lib/energy-sources.mjs'
import { measurementHeaders, discoveryHeaders, score } from './lib/energy-geo-results.mjs'
import { mkdir,readFile,readdir,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { benchmark,audit,links } from './lib/energy-benchmark.mjs'

import { csv } from './lib/energy-csv.mjs'

async function main([command='check',dir,...extra]) {
  if (!['export','check','score','score-discovery'].includes(command) || (command!=='check')!==Boolean(dir) || extra.length)
    throw Error('Use check | export OUTPUT_DIRECTORY | score COMPLETED_CSV | score-discovery DISCOVERY_CSV')
  const data=await benchmark()
  const result=audit(data)
  if (command==='score-discovery') {
    console.log(JSON.stringify(score(await readFile(dir,'utf8'),data.discovery,result.discoveryDigest),null,2))
    return
  }
  if (command==='score') {
    console.log(JSON.stringify(score(await readFile(dir,'utf8'),data.blind,result.testDigest),null,2))
    return
  }
  if (dir) {
    await mkdir(dir,{recursive:true})
    if ((await readdir(dir)).length) throw Error('Export to a new or empty directory to preserve existing results')
    const store=(name,content)=>writeFile(join(dir,name),content,{flag:'wx'})
    const byEvent=new Map(data.blind.map(row=>[row.event,row]))
    await store('catalog.csv',csv([['id','event','kind','record_type','title','product','region','profile_date','summary','review_check','documents','facts','questions','draft_path'],
      ...data.items.map(i=>[byEvent.get(i.event).id,i.event,byEvent.get(i.event).kind,i.stage,i.title,i.product,i.region,
        i.occurred??i.sources.map(s=>s.date).sort().at(-1),i.summary,i.check,i.sources.length,i.facts.length,i.questions.length,'/case/'+i.path])]))
    await store('questions.csv',csv([['event','kind','draft_path','stage','question','answer','evidence_ids','locator','source_date','official_url'],
      ...data.items.flatMap(i=>i.questions.map((q,n)=>{
        const refs=links(i,q)
        return [i.event,byEvent.get(i.event).kind,'/case/'+i.path+'#question-'+(n+1),i.stage,q.question,q.answer,
          ...['key','locator','date','url'].map(field=>refs.map(r=>r[field]).join(' | '))]
      }))]))
    await store('facts.csv',csv([['event','evidence_id','fact','publisher','source_date','locator','official_url','source_record','record_fingerprint','original_sha256'],
      ...data.items.flatMap(i=>i.facts.map(f=>{
        const source=i.sources.find(s=>s.id===f.ref)
        return [i.event,f.id,f.fact,publisher(source.url),source.date,f.locator,source.url,source.key||'',source.fingerprint||'',source.sha256||'']
      }))]))
    await store('blind.csv',csv([['id','zh','en'],...data.blind.map(b=>[b.id,b.zh,b.en])]))
    await store('answer-key.csv',csv([['id','kind','event','expected_path_after_review','reference_answer','facts','publishers','source_dates','locators','urls'],
      ...data.blind.map(b=>[b.id,b.kind,b.event,b.path,b.answer,...['claim','publisher','date','locator','url'].map(k=>b.evidence.map(x=>x[k]).join(' | '))])]))
    // Refuse to overwrite any completed measurements on a later export.
    await store('measurements.csv',csv([measurementHeaders,...data.blind.flatMap(b=>
      ['zh','en'].map(lang=>[result.testDigest,b.id,lang,...measurementHeaders.slice(3).map(()=>'')]))]))
    await store('discovery.csv',csv([['id','zh','en'],...data.discovery.map(p=>[p.id,p.zh,p.en])]))
    await store('discovery-key.csv',csv([['id','intent','guide_en','guide_zh','criterion','related_cases_after_review','original_case_records'],
      ...data.discovery.map(p=>[p.id,p.intent,p.path,'/zh'+p.path,p.criterion,
        p.examples.map(x=>x.path).join(' | '),p.evidence.map(e=>e.url).join(' | ')])]))
    await store('discovery-measurements.csv',csv([discoveryHeaders,...data.discovery.flatMap(p=>
      ['zh','en'].map(lang=>[result.discoveryDigest,p.id,lang,...discoveryHeaders.slice(3).map(()=>'')]))]))
    await store('audit.json',JSON.stringify(result,null,2)+'\n')
  }
  console.log(JSON.stringify(result,null,2))
}
main(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1})
