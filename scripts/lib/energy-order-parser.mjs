import { digest, publisher, validDate } from './energy-sources.mjs'

const months = ['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER']
const datePattern = new RegExp('('+months.join('|')+')\\s+(\\d{1,2})\\s*,\\s*(\\d{4})','gi')
const clean = s=>s.normalize('NFKC').replace(/\s+/g,' ').trim()
const fmt = n=>String(n).padStart(2,'0')
export const holderKey = s=>s.normalize('NFKD').toUpperCase().replace(/&/g,'AND').replace(/[^A-Z0-9]/g,'')
const check = (ok,msg)=>{ if(!ok) throw Error(msg) }

function dates(text) {
  return Array.from(text.matchAll(datePattern),m=>{
    const iso=m[3]+'-'+fmt(months.indexOf(m[1].toUpperCase())+1)+'-'+fmt(m[2])
    check(new Date(iso).toISOString().slice(0,10)===iso,'Invalid order date')
    return iso
  })
}

function docketID(docket) {
  const m = clean(docket).match(/^(\d\d)\s*-\s*(\d{1,3})\s*-\s*(LNG|CNG|NG)\b/i)
  return m ? m[1]+'-'+Number(m[2])+'-'+m[3].toUpperCase() : null
}

function captionKey(cover) {
  // PDF columns can interrupt a company name with a docket number.
  const caption=cover.split(/ORDER (?:GRANTING|VACATING) BLANKET/)[0]
    .replace(/(?:FE )?DOCKET NOS?\.?\s*\d\d\s*-\s*\d{1,3}\s*-\s*(?:LNG|CNG|NG)\b/g,'')
  return holderKey(caption).replace(/^UNITEDSTATESOFAMERICADEPARTMENTOFENERGY(?:OFFICEOFFOSSILENERGY(?:ANDCARBONMANAGEMENT)?|HYDROCARBONSANDGEOTHERMALENERGYOFFICE)/,'')
}

// The signed title page and the annual index must agree. Never use the requested volume as the operative limit.
export function readOrder(index, file) {
  check(index.url===file.url && publisher(file.url)==='US Department of Energy' && /^[a-f0-9]{64}$/.test(file.hash),'Invalid order source')
  const pages=file.pages.map(clean)
  const cover=pages[0].toUpperCase().replace(/[_]+/g,' ').replace(/\s+/g,' ')
  const grant=cover.match(/ORDER GRANTING BLANKET (?:AUTHORITY|AUTHORIZATION) (.+?) DOE\s*\/\s*(?:FE|FECM|HGEO)\s+ORDER NOS?\.?\s*(\d{4})\b/)
  check(grant && !/-[A-Z]/.test(cover.slice(grant.index+grant[0].length,grant.index+grant[0].length+2)),'Not a plain blanket grant')
  const order=grant[2]
  check(new RegExp('^'+order+'(?:$|[\\s&/,_;])').test(index.id),'Order number conflict')
  const issued=dates(cover).at(-1)
  check(validDate(issued) && issued===index.date,'Order issue date conflict')
  const docket=cover.match(/DOCKET NOS?\.?\s*(\d\d\s*-\s*\d{1,3}\s*-\s*(?:LNG|CNG|NG))\b/)?.[1].replace(/\s/g,'')
  check(docket && docketID(docket)===docketID(index.docket),'Docket conflict')
  const heading=captionKey(cover)
  const holder=clean(index.holder)
  const key=holderKey(holder)
  check(key.length>=4 && heading===key,'Holder conflict')
  const scope=grant[1].replace(/,? AND VACATING .+$/,'')
  const direction=[/\bIMPORT\b/.test(scope)?'import':'',/\bEXPORT\b/.test(scope)?'export':''].filter(Boolean)
  const products=[]
  if (/LIQUEFIED|\bLNG\b/.test(scope)) products.push('LNG')
  if (/COMPRESSED|\bCNG\b/.test(scope)) products.push('CNG')
  if (/NATURAL GAS/.test(scope.replace(/(?:LIQUEFIED|COMPRESSED) NATURAL GAS/g,''))) products.push('natural gas')
  const areas=[]
  if (/CANADA/.test(scope)) areas.push('Canada')
  if (/MEXICO/.test(scope)) areas.push('Mexico')
  if (/INTERNATIONAL/.test(scope)) areas.push('international sources')
  check(direction.length && areas.length && products.length && !/RE-?EXPORT|TRADE AGREEMENT|DOMESTIC SOURCES/.test(scope),'Complex trade scope')
  const doc=pages.join(' ')
  const start=doc.search(/ A\. [^_]{1,220}?\b(?:is|are|be) (?:hereby )?authorized\b/i)
  check(start>=cover.length-50,'Missing operative clause')
  const clause=doc.slice(start+4).split(/ B\. /)[0]
  const term = dates(clause)
  check(term.length>=2 && /\btwo[- ]year term\b/i.test(clause),'Missing two-year term')
  const [from,through]=term
  const days=(Date.parse(through)-Date.parse(from))/86400000+1
  check(days>=729 && days<=732 && Math.abs(Date.parse(from)-Date.parse(issued))<366*86400000,'Inconsistent effective period')
  const volumes=[...clause.matchAll(/\b(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:Bcf\b|billion cubic feet)/gi)]
  const amounts=volumes.map(v=>Number(v[1].replaceAll(',','')+(v[2]||'')))
  check(amounts.length===1 && amounts[0]>0 && amounts[0]<=100000,'Ambiguous volume')
  const cap=amounts[0]
  if (direction.length>1) check(/combined|aggregate|total volume|up to a total/i.test(clause),'Unclear aggregate')
  const modes=['pipeline','truck','vessel','rail'].filter(mode=>new RegExp('\\b'+mode+'s?\\b','i').test(clause))
  const vacated=grant[1].includes('VACATING') ? cover.match(new RegExp(order+'(?:,? AND | & | )(\\d{4})-A\\b'))?.[1] : undefined
  if (grant[1].includes('VACATING')) {
    check(!/VACATING .+AUTHORIZATIONS\b/.test(grant[1]),'Multiple earlier authorities')
    check(vacated && new RegExp('Order No\\.? '+vacated+'\\b.{0,100}?vacated','i').test(doc),'Unconfirmed replacement')
  }
  return {order,docket,issued,holder,direction,products,areas,modes,cap,from,through,
    ...(vacated ? {vacated} : {}), url:file.url,sha256:file.hash,clauseHash:digest(clause)}
}

export function readVacatur(index,file) {
  check(file.url===index.url && publisher(index.url)==='US Department of Energy' && /^[a-f0-9]{64}$/.test(file.hash),'Invalid vacatur source')
  const cover=clean(file.pages[0]).toUpperCase()
  const heading=captionKey(cover)
  const holder=clean(index.holder)
  const key=holderKey(holder)
  const issued=dates(cover).at(-1)
  const order=cover.match(/ORDER VACATING BLANKET .+?ORDER NO\.?\s+(\d{4}-A)\b/)?.[1]
  const docket=cover.match(/DOCKET NO\.?\s*(\d\d-\d{1,3}-(?:LNG|CNG|NG))\b/)?.[1]
  check(issued && validDate(issued) && issued===index.date && order && order===index.id && docket &&
    docketID(docket)===docketID(index.docket) && heading===key,'Vacatur index conflict')
  const vacated=order.slice(0,4)
  const clause=clean(file.pages.join(' ')).match(new RegExp('Order No\\.? '+vacated+'\\b.{0,90}?is hereby vacated, effective ([A-Za-z]+ \\d{1,2}, \\d{4})','i'))
  const effective=clause && dates(clause[1])[0]
  check(effective,'Missing effective date')
  return {order,holder,issued,docket,vacated,effective,url:index.url,sha256:file.hash,clauseHash:digest(clause[0])}
}

// The 2014–16 scans have no embedded text. Require two separately rendered readings and
// the full unit in the application. Never derive an approved limit from the request alone.
export function readScannedOrder(index,first,second) {
  check(first.url===second.url && first.hash===second.hash && first.total===4 && second.total===4,'Scan versions differ')
  const request=clean(first.pages[1])
  const stated=[...request.matchAll(/\b(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s+billion cubic feet\b/gi)]
  check(stated.length===1,'No single volume in full units')
  const requested=Number(stated[0][1].replaceAll(',','')+(stated[0][2]||''))
  const prepare=x=>clean(x).replace(/\bNO, /gi,'NO. ').replace(/\bDOE\s*\/\s*FE\b/gi,'DOE/FE')
  const a=prepare(first.pages[0]), b=prepare(second.pages[0])
  const heading=s=>holderKey(s.split(/ORDER GRANTING BLANKET/i)[1]?.split(/DOE\/FE/i)[0]||'')
  check(heading(a) && heading(a)===heading(b),'Scope differs between scans')
  const key=holderKey(index.holder)
  const alternative=s=>{
    const m=s.toUpperCase().match(/DOCKET NO\.?\s*(\d\d\s*-\s*\d{1,3}\s*-\s*(?:LNG|CNG|NG))\b/)
    return m && docketID(m[1])===docketID(index.docket) && captionKey(s.toUpperCase()).includes(key)
      && dates(s).at(-1)===index.date && s.endsWith(index.date.slice(0,4))
      && new RegExp('ORDER NO\\.? +'+index.id+'\\b','i').test(s)
  }
  check(/^\d{4}$/.test(index.id) && alternative(a) && alternative(b),'Missing corroborating cover')
  // The standard caption must match exactly in at least one rendering.
  const cover=captionKey(a.toUpperCase())===key?a:b
  const read=file=>{
    const clause=prepare(file.pages[2]).replace(/\bBef\b/g,'Bcf')
    const {clauseHash,...fields}=readOrder(index,{...file,pages:[cover,clause]})
    check(fields.cap===requested,'Application and operative limit differ')
    return {clauseHash,fields}
  }
  const primary=read(first), corroboration=read(second)
  check(digest(primary.fields)===digest(corroboration.fields),'Operative readings differ')
  return {...primary.fields,clauseHash:primary.clauseHash,scanHashes:[digest(first.pages),digest(second.pages)]}
}
