// Only send the public, unbranded prompt. Never pass the answer key or internal ETI data.
export const credentials = {
  openai: 'OPENAI_API_KEY',
  gemini: 'GEMINI_API_KEY',
  perplexity: 'PERPLEXITY_API_KEY',
}

export function sourceUrl(raw) {
  const url = new URL(raw)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw Error('Invalid citation')
  return url.href
}

export function parseAnswer(provider, data) {
  const gemini = provider === 'gemini'
  const steps = gemini ? data.steps : data.output
  if (!Array.isArray(steps) || (data.status && data.status !== 'completed'))
    throw Error('Incomplete response')
  const messages = steps.filter(s => s.type === (gemini ? 'model_output' : 'message'))
  if (messages.some(m => m.status && m.status !== 'completed')) throw Error('Incomplete message')
  const blocks = messages.flatMap(s => s.content).filter(b => b.type === (gemini ? 'text' : 'output_text'))
  const answer = blocks.map(b => b.text).join('\n').trim()
  if (!answer) throw Error('Missing answer')
  const proof = {openai:'web_search_call', gemini:'google_search_result', perplexity:'search_results'}[provider]
  const searched = steps.some(s => s.type === proof && (!s.status || s.status === 'completed'))
  const links = blocks.flatMap(b => b.annotations ?? []).filter(a => a.type === 'url_citation').map(a => a.url)
  let partial = blocks.some(b => !Array.isArray(b.annotations))
  if (provider === 'perplexity') {
    // Returned search results include unused pages. Only resolve actual inline references.
    const results = steps.filter(s => s.type === proof).flatMap(s => s.results ?? [])
    const refs = [...answer.matchAll(/\[(\d+(?:,\s*\d+)*)\]/g)].flatMap(m => m[1].split(',').map(Number))
    for (const id of refs) {
      const candidates = results.filter(r => Number(r.id) === id)
      if (candidates.length === 1 && candidates[0].url) links.push(candidates[0].url)
      else partial = true
    }
    if (results.length && !links.length) partial = true
  }
  const citations = []
  for (const raw of links) {
    try { citations.push(sourceUrl(raw)) } catch { partial = true }
  }
  return {
    search: searched ? 'on' : 'unknown', answer,
    citations: [...new Set(citations)], partial,
    reportedModel: data.model ?? null,
  }
}

export async function collectOne({provider, model, question}, key, request = fetch) {
  if (!key) throw Error('Missing provider key')
  const headers = {'Content-Type':'application/json'}
  if (provider === 'gemini') {
    headers['x-goog-api-key'] = key
    headers['Api-Revision'] = '2026-05-20'
  } else headers.Authorization = 'Bearer ' + key
  const [url, options] = {
    openai: ['https://api.openai.com/v1/responses', {model, store:false, tools:[{type:'web_search'}]}],
    gemini: ['https://generativelanguage.googleapis.com/v1beta/interactions', {model, tools:[{type:'google_search'}]}],
    perplexity: ['https://api.perplexity.ai/v1/agent', {effort:model}],
  }[provider]
  try {
    const res = await request(url, {
      method:'POST', headers, body:JSON.stringify({...options, input:question}),
      redirect:'error', signal:AbortSignal.timeout(90000),
    })
    if (!res.ok) return {search:'error', reason:'HTTP ' + res.status}
    return parseAnswer(provider, await res.json())
  } catch (e) {
    return {search:'error', reason:e.name === 'TimeoutError' ? 'timeout' : 'transport or response format'}
  }
}
