import { captureEditorial } from './lib/energy-editorial-proof.mjs'
import { checkRelated } from './lib/energy-order-actions.mjs'
import { csv } from './lib/energy-csv.mjs'
import { gasCases } from './lib/energy-gas-cases.mjs'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { join,resolve } from 'node:path'
import { capture,compareEvidence,recognize,relatedDecisions,reconcileGas,reconcileShips } from './lib/energy-archive.mjs'

const data=async name=>JSON.parse(await readFile(new URL('../data/'+name+'.json',import.meta.url),'utf8'))
const array=records=>'[\n'+records.map(r=>JSON.stringify(r)).join(',\n')+'\n]\n'

async function main([command,directory,option,...other]) {
  if(!directory||other.length)throw Error('Use verify CACHE | capture CACHE registers/epa/editorial/amendments/related/YEAR | scan CACHE [TESSERACT] | candidate CACHE NEW_DIR')
  const dir=resolve(directory)
  const editorial=await data('energy-cases')
  const supplements=await data('energy-evidence/amendments')
  if(command==='capture' && option) {
    await mkdir(dir,{recursive:true,mode:0o700})
    const result=option==='editorial'
      ? await captureEditorial(dir,editorial,await data('energy-evidence/review-pins'),(await data('energy-evidence/review-notes')).entries)
      : await capture(dir,option,editorial,supplements)
    if(result.errors?.length)process.exitCode=1
    return result
  }
  if(command==='scan')return recognize(dir,option||'tesseract')
  if(command==='verify'&&!option) {
    return compareEvidence(dir,await data('energy-evidence/ships'),await data('energy-evidence/gas'),editorial,supplements,await data('energy-evidence/order-actions'))
  }
  if(command!=='candidate'||!option)throw Error('Expected candidate CACHE NEW_DIR')
  // A candidate is always separate. Never replace the reviewed corpus or publish from this command.
  const {orders,excluded}=reconcileGas(dir),ships=reconcileShips(dir)
  const related=relatedDecisions(dir,orders,supplements)
  const {verified,held}=checkRelated(dir,related,orders)
  const output=resolve(option)
  await mkdir(output,{mode:0o700})
  for (const [key,records] of Object.entries({gas:orders,ships,excluded,related,'order-actions':verified,'held-actions':held})) {
    await writeFile(join(output,key+'.json'),array(records),{flag:'wx',mode:0o600})
  }
  const profileByOrder=new Map()
  for(const item of gasCases(orders))for(const s of item.sources)profileByOrder.set(s.id,{...s,event:item.event})
  const priorities=['shared_pdf','check_order_number','check_docket','index_differs','review_clause']
  const header=['review_only','index_check','index_year','index_order','index_docket','candidate_url_or_index',
    'prior_order','prior_docket','prior_event','prior_pdf','cover_amendments','cover_dockets','reading','pdf_sha256','hold_reason']
  const pending=held.toSorted(({row:a},{row:b})=>priorities.indexOf(a.review)-priorities.indexOf(b.review)||b.year-a.year)
  await writeFile(join(output,'amendment-review.csv'),csv([header,...pending.map(({row,reason})=>{
    const prior=field=>row.matches.map(id=>profileByOrder.get('doe-'+id)[field]).join(' | ')
    return [row.review,row.priority,row.year,row.id,row.docket,row.url,row.matches.join(' | '),
      prior('docket'),prior('event'),prior('url'),row.cover?.numbers.join(' | ')||'',
      row.cover?.dockets.join(' | ')||'',row.reading||'',row.sha256||'',reason]
  })]),{flag:'wx',mode:0o600})
  return {orders:orders.length,ships:ships.length,excluded:excluded.length,related:related.length,verified:verified.length,held:held.length}
}
main(process.argv.slice(2)).then(result=>console.log(JSON.stringify(result,null,2))).catch(e=>{
  console.error(e.message)
  process.exitCode=1
})
