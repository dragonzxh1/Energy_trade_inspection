import { digest, publisher, validDate } from './energy-sources.mjs'
import {load} from 'cheerio'
// Parse literal JSON payloads only. Never run JavaScript supplied by a news site.
function parsePress(html) {
  const $=load(html)
  const rows=[]
  function collect(node){
    if(!node || typeof node!=='object')return
    if(node.id?.startsWith?.('/press-room/') && node.title && node.date)rows.push(node)
    else for(const v of Object.values(node))collect(v)
  }
  for(const e of $('script').toArray()){
    const body=$(e).text()
    if(!body.startsWith('self.__next_f.push(['))continue
    const data=JSON.parse(body.slice(body.indexOf('['),-1))[1]
    if(typeof data!=='string'||!data.includes('/press-room/'))continue
    for(const line of data.split('\n')){
      const value=line.slice(line.indexOf(':')+1)
      if(!value.startsWith('[')&&!value.startsWith('{'))continue
      let root
      try{root=JSON.parse(value)}catch{continue}
      collect(root)
    }
  }
  return rows
}

const energy = /\b(?:bunkers?|bunkering|petroleum|gasoil|gas oil|diesel|crude(?: oil)?|oil tankers?|fuel(?:s)?|gasoline|LNG|natural gas|petrol|kerosene|refiner(?:y|ies))\b/i
const clean=s=>s.replace(/\s+/g,' ').trim()
const assert=(ok,message)=>{if (!ok) throw Error(message)}

// A healthy news index can contain no energy news. Distinguish it from a broken parser.
function issue(index,agency) {
  const latest=new Map()
  for (const entry of index) {
    const {url,date,title,description}=entry
    if (publisher(url)!==agency || !validDate(date) || !title) continue
    const fingerprint=digest([title,date,description])
    const current=latest.get(url)
    assert(!current || current.fingerprint===fingerprint,'Conflicting news entries')
    latest.set(url,{url,date,title,fingerprint,relevant:energy.test(title+' '+description)})
  }
  assert(latest.size>0 && latest.size>=index.length*0.85,'Empty or incomplete '+agency+' index')
  const all=[...latest.values()]
  return {examined:all.length,date:all.map(r=>r.date).sort().at(-1),
    rows:all.filter(r=>r.relevant).map(({url,date,title,fingerprint})=>({url,date,title,fingerprint}))}
}

export function singaporePress(html) {
  const rows=parsePress(html).map(r=>({
    url:'https://www.cpib.gov.sg'+r.id.replace(/\/$/,'')+'/',
    date:r.date.replace(/^\$D/,'').slice(0,10),title:clean(r.title),description:clean(r.description||'')
  }))
  return issue(rows,'Singapore CPIB')
}

export function euPress(html) {
  const $=load(html)
  const records=[]
  for(const el of $('article.ecl-content-item').toArray()) {
    const link=$(el).find('a[href*="/media/news/"]').first()
    const href=link.attr('href') || ''
    const url=new URL(href,'https://www.eppo.europa.eu').href
    const date=url.match(/-(\d{4}-\d{2}-\d{2})_en$/)?.[1]
    records.push({url,date,title:clean(link.text()),description:clean($(el).find('.ecl-content-block__description').text())})
  }
  return issue(records,'European Public Prosecutor’s Office')
}

// The general publication index also lists meetings and service pages. Only dated
// prosecution announcements can become leads. Never follow a URL from this file.
export function dutchPress(xml) {
  const $=load(xml,{xml:true})
  assert($('urlset').length===1 && xml.trimEnd().endsWith('</urlset>'),'Incomplete Dutch publication index')
  const pages=$('urlset > url').toArray(),links=new Set(),rows=[]
  let latest=''
  const topics=/(?:^|-)(?:olie|stookolie|aardolie|gasolie|diesel(?:olie)?|brandstof(?:fen|handel|fraude)?|tankopslag|olietankers?|bunker(?:en|olie|fraude|brandstof)?|kerosine|benzine|petroleum|aardgas|lng|lpg|raffinaderij(?:en)?|biobrandstoffen|biodiesel|oliehandel|oliefraude|opslagfraude)(?:-|$)/i
  for(const el of pages) {
    const url=$(el).children('loc').text().trim()
    const updated=$(el).children('lastmod').text().trim()
    const date=updated.slice(0,10)
    assert(url.startsWith('https://www.om.nl/') && !links.has(url) && validDate(date)
      && /^\d{4}-\d\d-\d\dT/.test(updated) && Number.isFinite(Date.parse(updated)),'Invalid Dutch index row')
    links.add(url)
    if(date>latest)latest=date
    const match=url.match(/^https:\/\/www\.om\.nl\/actueel\/nieuws\/(\d{4})\/(\d\d)\/(\d\d)\/([^/]+)$/)
    if(!match || !topics.test(match[4]))continue
    const issued=match.slice(1,4).join('-')
    assert(validDate(issued) && publisher(url)==='Dutch Public Prosecution Service','Invalid Dutch news record')
    rows.push({url,title:match[4].replace(/-/g,' ')+' (index)',date:issued,fingerprint:digest([url,updated])})
  }
  assert(pages.length>0,'Empty Dutch publication index')
  return {examined:pages.length,date:latest,rows}
}
