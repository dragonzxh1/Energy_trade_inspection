import type { MetadataRoute } from 'next'

const APP_URL = 'https://etiverify.com'

// Search and AI retrieval clients each publish their own agent token. Naming them
// explicitly removes any ambiguity about whether a request is welcome, and keeps the
// general rule below unchanged for everything else.
const AI_CRAWLERS = [
  'GPTBot',            // OpenAI training crawl
  'OAI-SearchBot',     // OpenAI search index
  'ChatGPT-User',      // OpenAI user-initiated fetch
  'ClaudeBot',         // Anthropic training crawl
  'Claude-User',       // Anthropic user-initiated fetch
  'Claude-SearchBot',  // Anthropic search index
  'anthropic-ai',      // Anthropic legacy agent token
  'PerplexityBot',     // Perplexity search index
  'Perplexity-User',   // Perplexity user-initiated fetch
  'Google-Extended',   // Gemini grounding and training
  'Applebot-Extended', // Apple Intelligence retrieval
  'CCBot',             // Common Crawl, the upstream corpus for several engines
  'meta-externalagent', // Meta AI retrieval
]

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: AI_CRAWLERS,
        allow: '/',
        // A named group overrides the wildcard rule, so the private paths are
        // repeated here. Guide pages, case pages and llms.txt stay open; the
        // entity profiles, search and account surfaces do not.
        disallow: [
          '/api/',
          '/account',
          '/watchlist',
          '/sign-in',
          '/upgrade',
        ],
      },
      {
        userAgent: '*',
        allow: '/',
        disallow: [
          '/api/',
          '/account',
          '/watchlist',
          '/sign-in',
          '/upgrade',
        ],
      },
    ],
    sitemap: `${APP_URL}/sitemap.xml`,
    host: 'etiverify.com',
  }
}
