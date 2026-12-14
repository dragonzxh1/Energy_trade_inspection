import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, unlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { captureEditorial } from './lib/energy-editorial-proof.mjs'
import { editorial } from './lib/energy-semantic-checks.mjs'
import { publisher } from './lib/energy-sources.mjs'

const dir=mkdtempSync(join(tmpdir(),'eti-proof-'))
const data=name=>JSON.parse(readFileSync(new URL('../data/energy-evidence/'+name+'.json',import.meta.url),'utf8'))
const docs=await editorial(), pins=data('review-pins'), reviews=data('review-notes').entries
const pause=()=>{},never=()=>assert.fail('Unexpected network request')
const mock=async(url,opts)=>{
  assert.equal(opts.redirect,'error')
  return new Response('<title>Access denied</title>'.repeat(30))
}
try {
  const unsafe={...docs[0],sources:[{id:'x',url:'https://example.org/'}]}
  await assert.rejects(captureEditorial(dir,[unsafe],pins,reviews,never,pause),/Unsupported/)
  const fail=await captureEditorial(dir,docs,pins,reviews,mock,pause)
  assert.equal(fail.stopped,true)
  assert.equal(fail.errors.length,3)
  assert.equal(fail.added,0)
  assert.equal(readdirSync(dir).length,0)
  console.log('PASS disallowed publisher, challenge pages, bounded failures and no partial receipt')
  const cache=process.argv[2]
  if (cache) {
    const byUrl=new Map(docs.flatMap(i=>i.sources).map(s=>[publisher(s.url)==='Rechtspraak'?
      'https://data.rechtspraak.nl/uitspraken/content?id='+new URL(s.url).searchParams.get('id'):s.url,s.url]))
    const replay=async(url,opts)=>{
      assert.equal(opts.redirect,'error')
      const source=byUrl.get(url)
      const ext=publisher(source)==='US Court of Appeals, Third Circuit'?'.pdf':'.html'
      const name='review-'+createHash('sha256').update(source).digest('hex')+ext
      return new Response(readFileSync(join(cache,name)))
    }
    const result=await captureEditorial(dir,docs,pins,reviews,replay,pause)
    assert.deepEqual(result.errors,[])
    assert.ok(result.added>0 && result.indexed>0 && result.epa>0)
    const repeat=await captureEditorial(dir,docs,pins,reviews,never,pause)
    assert.equal(repeat.cached,result.added)
    assert.equal(repeat.added,0)
    assert.deepEqual(repeat.errors,[])
    console.log('PASS offline direct capture, index isolation, separate EPA and no repeat requests',result)
  }
} finally {
  for (const name of readdirSync(dir)) {
    assert.match(name,/^review-[a-f0-9]{64}\.(html|pdf)$/)
    unlinkSync(join(dir,name))
  }
  rmdirSync(dir)
}
