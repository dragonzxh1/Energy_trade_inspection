import assert from 'node:assert/strict'
import {benchmark,audit} from './lib/energy-benchmark.mjs'
import {parseAnswer,collectOne} from './lib/geo-providers.mjs'
import {plan,reviewTemplate,summarize,compare} from './lib/geo-monitor.mjs'

const data = await benchmark()
const hash = audit(data).discoveryDigest
const providers = ['openai:fixture','gemini:fixture','perplexity:fast']
const jobs = plan(data.discovery,hash,providers)
assert.equal(jobs.length,24)
assert.equal(plan(data.discovery,hash,providers,true).length,84)
assert.throws(() => plan(data.discovery,hash,['manual:bad/../name']))
assert.throws(() => plan(data.discovery,hash,[providers[0],providers[0]]))
const site = 'https://etiverify.com/zh/guides/fake-trading-company'
const rival = 'https://veripetro.com/check'
const inline = {type:'url_citation',url:site}
const content = {type:'output_text',text:'See ETI Verify [1]',annotations:[inline,inline]}
const message = {type:'message',content:[content]}
const web = {type:'web_search_call',status:'completed'}
const responses = {
  openai:{status:'completed',output:[web,message]},
  gemini:{steps:[{type:'google_search_result'},{type:'model_output',content:[{...content,type:'text'}]}]},
  perplexity:{output:[{type:'search_results',results:[{id:1,url:site},{id:2,url:rival}]},
    {type:'message',content:[{...content,annotations:[]}]}]},
}
for (const provider of Object.keys(responses)) {
  const job = jobs.find(j=>j.provider===provider)
  const response = await collectOne(job,'fake',async (url,config) => {
    assert.equal(JSON.parse(config.body).input,job.question)
    assert.ok(!config.body.includes('etiverify'))
    assert.equal(config.redirect,'error')
    return {ok:true,json:async()=>responses[provider]}
  })
  assert.deepEqual(response.citations,[site])
  assert.equal(response.partial,false)
  assert.equal(response.search,'on')
}
assert.equal(parseAnswer('openai',{output:[message]}).search,'unknown')
assert.throws(()=>parseAnswer('openai',{status:'incomplete',output:[web,message]}))
assert.equal(parseAnswer('perplexity',{output:[{type:'search_results',results:[]},message]}).partial,true)
const failed = await collectOne(jobs[0],'fake',async()=>({ok:false,status:429}))
assert.deepEqual(failed,{search:'error',reason:'HTTP 429'})
assert.ok(!JSON.stringify(await collectOne(jobs[0],'fake',async()=>{throw Error('secret')})).includes('secret'))
const row = {date:'2026-12-16',job:jobs[0],...parseAnswer('openai',responses.openai),
  review:{complete:true,mentioned:true,recommended:true,wrong:false,verifiedUrl:site,note:'Checked the cited claim'}}
const report = (round,rows) => ({round,testDigest:hash,groups:summarize(round,jobs,rows,data.discovery)})
const previous = report('a',[{...row,citations:[rival],review:{...row.review,verifiedUrl:'',mentioned:false,recommended:false}}])
const current = report('b',[row,{...row,job:jobs[2],partial:true},{...row,job:jobs[4],search:'error'},
  {...row,job:jobs[6],review:reviewTemplate()}])
const zh = current.groups[0]
assert.equal(zh.reviewed,1)
assert.equal(zh.attempts,4)
assert.equal(zh.pending,2)
assert.deepEqual(zh.observedETILinks,['D01','D02','D12'])
assert.deepEqual(zh.verifiedIds,['D01'])
assert.deepEqual(zh.citedDomains,{'etiverify.com':1})
assert.equal(zh.errors,1)
assert.equal(zh.citationRate,1)
assert.equal(zh.targetRate,1)
assert.equal(zh.recommendationRate,1)
assert.equal(current.groups[1].citationRate,null)
assert.deepEqual(compare(current,previous)[0].gained,['D01'])
assert.equal(compare(current,previous)[0].paired,1)
assert.throws(()=>compare(current,{...previous,testDigest:'stale'}))
assert.throws(()=>report('b',[row,row]))
assert.throws(()=>report('b',[{...row,job:{...row.job,question:'injected'}}]))
assert.throws(()=>report('b',[{...row,citations:[rival]}]))
const spoof = 'https://etiverify.com.invalid/zh/guides/fake-trading-company'
assert.throws(()=>report('b',[{...row,citations:[spoof],review:{...row.review,verifiedUrl:spoof}}]))
assert.throws(()=>report('b',[{...row,review:{...row.review,wrong:true}}]))
console.log('PASS provider fixtures, citation boundaries, incomplete samples, verified recommendations and paired comparisons')
