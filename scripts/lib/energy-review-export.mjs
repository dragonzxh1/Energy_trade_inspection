import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { csv } from './energy-csv.mjs'
import { readCorpus } from './energy-corpus.mjs'
import { digest } from './energy-sources.mjs'

// Never export private uploads, database payloads, unreviewed titles, raw model responses,
// access tokens, or the publish command. Keep the machine-readable status codes.
export async function exportReviews(out,report) {
  const {rows,releaseHash,...stats}=report
  const items=await readCorpus()
  const byEvent=new Map(items.map(i=>[i.event,i]))
  const groups={eligible:[],blocked:[],hold:[],incomplete:[],inactive:[]}
  const format=r=>r.state!=='pending'?'inactive':r.result!=='passed'?r.result:r.eligible?'eligible':'blocked'
  const labels={eligible:'符合批次条件',blocked:'限制公开',hold:'暂存',incomplete:'检查未完成',inactive:'非待发版本'}
  const kinds={editorial:'案件及监管事件',gas:'天然气许可档案',vessel:'船舶档案'}
  const data=[['处理结果','类别','事件编号','标题','内容检查','公开限制','暂存或未完成原因','信号及复查','事实数','问答数',
    '来源核对','独立复核','复核说明','MiniMax 有效检查项数','MiniMax 初检提示','数据库状态','最新记录与当前一致且有效',
    '最近检查时间 UTC','稿件摘要 SHA256','检查依据 SHA256']]
  for (const r of rows) {
    const group=format(r)
    groups[group].push(r)
    // Do not label an unrecognised draft with an unrelated current title.
    const item=!r.reasons.includes('unrecognized_revision') && byEvent.get(r.event)
    data.push([labels[group],kinds[r.kind],r.event,item?.title||'',r.result,r.releaseBlocks.join(' | '),r.reasons.join(' | '),
      r.hints.join(' | '),r.facts,r.questions,r.evidence.join(' | ')||({gas:'DOE 原始授权及变更',vessel:'按 IMO 比对历史名单'})[r.kind]||'',
      r.reading?.by||'',r.reading?.note||'',r.modelUnits,r.modelFlags.join(' | '),r.state,r.recorded,r.checkedAt?.toISOString()||'',r.revision,r.context])
  }
  const totals=rs=>({rows:rs.length,facts:rs.reduce((s,r)=>s+r.facts,0),questions:rs.reduce((s,r)=>s+r.questions,0)})
  const summary={...stats,corpusDigest:digest(items),candidateBatch:!!releaseHash,
    distribution:Object.fromEntries(Object.entries(groups).map(([k,rs])=>[k,totals(rs)])),
    references:rows.reduce((counts,r)=>{
      for (const method of r.evidence) counts[method]=(counts[method]||0)+1
      return counts
    },{}),minimax:{validUnits:rows.reduce((n,r)=>n+r.modelUnits,0),flags:rows.flatMap(r=>r.modelFlags).length,
      corroborated:rows.flatMap(r=>r.hints).filter(h=>h.startsWith('corroborated/')).length}}
  await mkdir(out,{mode:0o700})
  await writeFile(join(out,'review.csv'),csv(data),{flag:'wx',mode:0o600})
  await writeFile(join(out,'summary.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx',mode:0o600})
  return summary
}
