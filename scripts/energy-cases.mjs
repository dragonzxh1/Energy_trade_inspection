import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { discover, validateCases } from './lib/energy-sources.mjs'
import { transact, observe, stage, decide, queue } from './lib/energy-review.mjs'

async function main([command='check', ...args]) {
  const decisions = ['publish','reject','withdraw']
  if (!['check','discover','collect','stage','queue',...decisions].includes(command)
    || args.length !== (decisions.includes(command) ? 4 : 0)) {
    throw new Error('Use check | discover | collect | stage | queue | publish/reject/withdraw EVENT DIGEST REVIEWER "reason"')
  }
  // Decisions work from the stored revision, even when the next input batch is invalid.
  const items = decisions.includes(command) || command === 'queue' ? [] :
    validateCases(JSON.parse(await readFile(new URL('../data/energy-cases.json',import.meta.url),'utf8')))
  if (command === 'check') return {
    events: items.length,
    sources: new Set(items.flatMap(item => item.sources.map(s => s.url))).size,
    facts: items.flatMap(item => item.facts).length,
    questions: items.flatMap(item => item.questions).length,
    multiSourceEvents: items.filter(item => item.sources.length > 1).length,
  }
  const leads = ['discover','collect'].includes(command) ? await discover(items) : []
  if (command === 'discover') return leads
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL explicitly')
  const db = new pg.Client({connectionString:process.env.DATABASE_URL})
  await db.connect()
  try {
    return await transact(db, async () => {
      if (command === 'collect') return observe(db,leads)
      if (command === 'stage') return stage(db,items)
      if (command === 'queue') return queue(db)
      await decide(db,command,...args)
      return {command,event:args[0],digest:args[1]}
    })
  } finally {
    await db.end()
  }
}
main(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(error=>{
  console.error(error.message)
  process.exitCode=1
})
