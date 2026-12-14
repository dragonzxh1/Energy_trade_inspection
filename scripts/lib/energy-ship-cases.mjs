import { digest, validDate } from './energy-sources.mjs'
import { isIMO } from './energy-registers.mjs'
import { UK_SHIPS, CANADA_SHIPS, US_TANKERS } from './energy-endpoints.mjs'

const label = s => s.trim().toUpperCase()
const same = (a,b) => label(a) === label(b)
const flagLabel = s => label(s).replace(/ & /g,' AND ')

export function shipCase(records) {
  const [uk,ca,us] = records
  const u = uk.row, c = ca.row, t = us?.row
  const {imo,id,name,cargo,listed,updated} = u
  if (!isIMO(imo) || !['LNG','Petroleum'].includes(cargo) || !/^RUS\d+$/.test(id)
    || records.length<2 || records.length>3 || !/tanker/i.test(c.type)
    || !/^\d{4}$/.test(c.built) || !validDate(listed) || !validDate(updated) || updated<listed || updated>uk.date || !name || !c.name) throw Error('Check vessel identity '+imo)
  const sources = records.map(({row,fingerprint,date},i)=>{
    if (!validDate(date) || row.imo!==imo || digest(row)!==fingerprint) throw Error('Unverified source record '+imo)
    return {id:['uk','canada','treasury'][i],url:[UK_SHIPS,CANADA_SHIPS,US_TANKERS][i],key:imo,date,fingerprint}
  })
  const facts=[], questions=[]
  const evidence=(key,ref,where,fact)=>facts.push({id:key,ref,locator:where,fact})
  const qa=(key,question,answer,...support)=>questions.push({question,answer,evidence:key,...(support.length ? {support} : {})})
  const nameDiff = !same(name,c.name)
  const yearDiff = u.built.length && !u.built.includes(c.built)
  const flag = u.flags[0]
  const change = t && flag && flagLabel(flag)!==flagLabel(t.flag)
  const type = c.type.replace(/\s*\/\s*/g,'/')
  const ukRef = id+' · IMO '+imo
  const caRef = 'Schedule 1.1 ship table · '+imo
  const trade = cargo==='LNG'?'liquefied natural gas':'oil or oil products'
  const tags=['Vessel identity','Sanctions history']
  const names=[...new Set([name,c.name,t?.name].filter(Boolean).map(label))]
  const prompts=[]
  if (nameDiff) {
    tags.push('Name mismatch')
    prompts.push('Compare the dated registry extract behind each name with the certificate of registry for IMO '+imo+'.')
  }
  if (yearDiff) {
    tags.push('Build year mismatch')
    prompts.push('Ask the classification society for the construction and delivery dates of hull '+imo+'.')
  }
  if (change) {
    tags.push('Flag discrepancy')
    prompts.push('Check the registration period for each flag against the proposed loading date.')
  }
  if (!prompts.length) {
    prompts.push('Obtain the registry certificate for IMO '+imo+' and compare its particulars with the fixture and insurance schedule.')
  }

  evidence('entry','uk',ukRef+' · DateDesignated and Names',
    `The UK register records ${listed} as the designation date for ${id}, linking ${name} to IMO ${imo}.`)
  evidence('grounds','uk',ukRef+' · UKStatementofReasons',
    `The stated UK grounds for ${id} concern carriage of ${trade} from Russia to a third country. The statement addresses the vessel.`)
  evidence('name','canada',caRef+' · Ship name',
    `Canada’s ${ca.date} table identifies ${c.name} by IMO ${imo}.`)
  evidence('type','canada',caRef+' · Ship type',
    `The Canadian entry for IMO ${imo} classifies ${c.name} as “${c.type}”.`)
  evidence('built','canada',caRef+' · Ship build date',
    `Canada gives ${c.built} as the build year for IMO ${imo}.`)
  if (u.built.length) evidence('uk-year','uk',ukRef+' · YearBuilt',
    `The UK construction year field for ${id} gives ${u.built.join(' and ')}.`)
  if (flag) evidence('flag','uk',ukRef+' · CurrentBelievedFlagOfShip',
    `The UK record for IMO ${imo} gives ${flag} in the believed flag field. The last update shown for this entry is ${updated}.`)
  if (t) evidence('us','treasury','Tanker reference · IMO '+imo,
    `On ${us.date}, the US Treasury described IMO ${imo} as the ${t.flag}-flagged ${t.type} ${t.name}.`)

  if (nameDiff) {
    qa('name',`Do ${name} and ${c.name} refer to the same tanker in the Canadian and UK records?`,
      `Both entries use IMO ${imo}. Canada gives ${c.name} and UK reference ${id} gives ${name}. These records alone do not establish when a name changed or which name is current.`,'entry')
  } else {
    qa('name',`How do the Canadian and UK records identify ${c.name} (IMO ${imo})?`,
      `Use IMO ${imo}. It appears in Canada’s ship table under ${c.name} and in UK entry ${id} under ${name}. Confirm that the ship on the fixture has this exact identifier before attributing either entry.`,'entry')
  }
  qa('entry',`When did the UK specify IMO ${imo} and which reference should appear in a screening file?`,
    `Use ${listed} and ${id} for ${name}. The register was generated on ${uk.date}. Keep the original action date separate from the date of your search.`)
  qa('grounds',`What energy trade does the UK record cite for ${name} (IMO ${imo})?`,
    `The UK statement for ${id} concerns ${trade} carried from Russia to a third country. For a new offer, establish that cargo’s origin independently with port and loading records.`)
  if (yearDiff) {
    qa('built',`Which build year should I use to check the identity of IMO ${imo}?`,
      `Canada gives ${c.built} for ${c.name}. The UK gives ${u.built.join(' and ')} under ${id}. Preserve both entries and check the yard and class records before resolving the discrepancy.`,'uk-year')
  } else if (u.built.length) {
    qa('built',`Can the build year on the particulars for ${c.name} help check a possible match to IMO ${imo}?`,
      `For IMO ${imo}, both Canada and the UK record ${c.built}. Use it as a secondary check alongside the IMO number and the vessel’s registry certificate.`,'uk-year')
  } else {
    qa('built',`What construction detail can I compare with the ship particulars for IMO ${imo}?`,
      `Canada records ${c.built} for ${c.name}. Compare the reported construction year with the class record, especially if the seller gives only a ship name.`)
  }
  if (t) {
    const mismatch = !same(t.name,c.name)
    qa('us',mismatch ? `Why does a Treasury search for ${t.name} also matter for ${c.name}?` :
      `What does the January 2025 US Treasury release say about IMO ${imo}?`,
    `The release identifies ${t.name} under ${t.flag}’s flag. Canada records ${c.name} with the same IMO ${imo}. Use the dated reference to reconcile the names, then check the current US record separately.`,'name')
  }
  if (flag) {
    if (change) qa('flag',`Which flags appear for IMO ${imo} in the US and UK evidence?`,
      `Treasury reported ${t.flag} on ${us.date}. UK entry ${id} gives ${flag} as its believed flag. Request registry history for the dates in dispute before drawing a conclusion about any flag change.`,'us')
    else qa('flag',`Is the flag recorded for ${name} under ${id} enough to verify a charter offer?`,
      `The UK field for IMO ${imo} records ${flag} as a believed flag. For a fixture, obtain confirmation from the relevant registry for the voyage date and verify the operator separately.`)
  }
  if (!flag || !t || cargo==='LNG') {
    qa('type',`Can the ship type for IMO ${imo} confirm the cargo in a ${cargo==='LNG'?'gas':'fuel'} offer?`,
      `Canada classifies ${c.name} (IMO ${imo}) as “${type}”. That describes the ship. Match the proposed cargo to the bill of lading, terminal records and inspection certificate for this voyage.`)
  }
  let detail = nameDiff ? `Canada names ${c.name} and the UK names ${name} for the same IMO.` :
    `The UK and Canada both identify ${c.name} by IMO ${imo}.`
  if (yearDiff) detail+=` The build years differ (${u.built[0]} in the UK and ${c.built} in Canada).`
  else if (change) detail+=` The UK and US records cite different flags, ${flag} and ${t.flag}.`
  else if (t) detail+=` The US Treasury also refers to this hull as ${t.name} in its January 2025 release.`
  else detail+=` Canada gives ${c.built} as the build year and lists the vessel in the ${type.toLowerCase()} category.`
  return {
    event:'uk-ship-'+id.toLowerCase(),path:'imo-'+imo+'-uk-canada-tanker-check',
    occurred:listed,region:'United Kingdom / Canada',product:cargo,stage:'Ship specification',
    tags,entities:names,title:`${name}${nameDiff?' / '+c.name:''} (IMO ${imo}) and UK ship entry ${id}`,
    summary:detail+' This is a historical identity check. Recheck the applicable lists before trading.',
    check:prompts.join(' '),sources,facts,questions,
  }
}
