# Public trade fraud checks

## Local verification

Use a disposable PostgreSQL 16 database on 127.0.0.1 named `eti_geo_audit`. Set DATABASE_URL and use the same database for the app and scripts. Use a second empty local database prefixed with `eti_acceptance` for the trade suite. Never run these scripts against a production server.

1. Run `npm run type-check` and `bash scripts/build-production-release.sh` in an isolated Linux checkout with dependencies installed and no mounted runtime secrets.
2. Run `node scripts/migrate.mjs`, `node scripts/test-fraud-evidence.mjs` and `node scripts/sync-fraud-alerts.mjs` in the local audit environment. Both source imports must succeed.
3. Start the built app with local test configuration. Set ETI_TEST_BASE_URL to the local HTTP origin. Run `node scripts/test-geo.mjs`. The test creates and removes its own random fixture rows. Confirm 28 localized pages, the six bilingual evidence checks with inline sources and language-preserving links, two company sitemap pages, public cases only, name review, domain match, directory conflict and invalid input.
4. Restart the app against the second database after migrations. With the same settings in the test process, run `npm run test:trade-screening`. Set up the local document extraction fixture for document tests. Respect any Retry-After response.
5. Inspect the English check on desktop and the Chinese version on mobile. Confirm that a submitted value stays out of the address bar, warnings remain distinct from sanctions, and the language link preserves the topic.

## Release

Verify the pre-migration backup and note the active release path. Install into an independent candidate. Run migrations 070 and 071, then the industry sync. Compare source totals, domain counts, public demo exclusions and accepted sanctions readiness before switching. A rejected source keeps the preceding snapshot. A valid sync timestamp describes import time only.

Use the release gate in scripts/deploy.sh for activation. Check canonical redirects, OAuth providers, sitemap shards, representative pages and an anonymous POST. Restore the previous release symlink and restart the app if the candidate fails. Retain backups. Do not restore a complete database over later user activity. The previous code expects the directory URL in scam_url, so reconcile that field from official_url before reverting industry reads.

## Discovery measurement

Keep a fixed unbranded question set. Record the platform, model, search mode, date, exact question, source URLs, explicit product mention, recommendation and mistaken attributions separately. Verify a sample of non-brand landings and aggregate conversions without logging submitted names, emails or domains. Only compare runs with matching platform and mode. Crawl counts alone do not measure citations.
