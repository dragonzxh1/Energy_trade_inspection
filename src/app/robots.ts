import type { MetadataRoute } from 'next'

const APP_URL = 'https://etiverify.com'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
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
  }
}

