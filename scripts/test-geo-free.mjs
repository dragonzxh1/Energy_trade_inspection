import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {budget,candidates,googleAI,publicQuestions,searchBody,webmasterCsv} from './lib/geo-free.mjs'
const prompts=JSON.parse(await readFile(new URL('../data/energy-evidence/discovery.json',import.meta.url)))
assert.equal(publicQuestions(prompts,false).length,8)
assert.equal(publicQuestions(prompts,true).length,28)
assert.throws(()=>publicQuestions([{...prompts[0],en:'site:etiverify.com'}],false))
const base = {key:{usage:6,limit:null},account:{current_plan:'Researcher',plan_usage:6,plan_limit:1000,paygo_usage:0,paygo_limit:null}}
assert.equal(budget(base,0,true),'ok')
assert.equal(budget(base,0,false),'confirm-paygo-off')
assert.notEqual(budget(base,400,true),'ok')
for (const change of [{plan_usage:400},{plan_usage:null},{paygo_usage:1},{current_plan:'Bootstrap'},{paygo_limit:12},{paygo_enabled:true},{plan_limit:1500}])
  assert.notEqual(budget({...base,account:{...base.account,...change}},0,true),'ok')
assert.notEqual(budget({...base,key:{usage:6,limit:6}},0,true),'ok')
assert.notEqual(budget({},0,true),'ok')
assert.equal(searchBody('a').search_depth,'basic')
assert.equal(searchBody('a').auto_parameters,false)
assert.throws(()=>candidates({results:[],usage:{credits:2}}))
assert.deepEqual(candidates({results:[{url:'https://www.etiverify.com/a?key=redact'},{url:'https://etiverify.com.example.org/'}],usage:{credits:1}}).eti,['/a'])
assert.equal(webmasterCsv('Page URL,Total Citations\nhttps://etiverify.com/guides,4','bing').exportedPageTotals.citations,4)
assert.equal(webmasterCsv('热门网页,点击次数,展示次数\nhttps://etiverify.com/,20,"1,000"','google').exportedPageTotals.impressions,1000)
assert.throws(()=>webmasterCsv('URL,Citations\nhttps://example.org/,1','bing'))
assert.throws(()=>webmasterCsv('URL,Citations\nhttps://etiverify.com/,1\nhttps://etiverify.com/,1','bing'))
assert.throws(()=>webmasterCsv('URL,Citations\nhttps://etiverify.com/,-2','bing'))
const test = await googleAI('test','sc-domain:etiverify.com','2026-11-01','2026-11-07',async(url,cfg)=>{
  assert.equal(JSON.parse(cfg.body).scope,'generativeAi')
  assert.ok(url.startsWith('https://www.googleapis.com/'))
  return {ok:true,json:async()=>({rows:[{keys:['2026-11-01'],impressions:10,clicks:1}]})}
})
assert.equal(test.days[0].impressions,10)
console.log('PASS free-plan guard, prompt scope, URLs, Search Console AI and Bing CSV')
