// SPDX-License-Identifier: Apache-2.0
// Gathers the site data into .cache/site-data.json (docs/spec/styles-site.md). Run with Bun.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPromptBuckets, buildPrompts, buildSiteData } from '../src/lib/build-data'
import { CACHE } from '../src/lib/paths.mjs'

const data = await buildSiteData()
mkdirSync(CACHE, { recursive: true })
writeFileSync(join(CACHE, 'site-data.json'), JSON.stringify(data))
writeFileSync(
  join(CACHE, 'prompts.json'),
  JSON.stringify(await buildPrompts(data.styles.map((s) => s.id))),
)
writeFileSync(
  join(CACHE, 'prompt-buckets.json'),
  JSON.stringify(buildPromptBuckets(data.styles.map((s) => s.id))),
)
console.log(
  `site data: ${data.styles.length} styles, ${Object.keys(data.templates).length} templates, ${Object.keys(data.fonts).length} font families`,
)
// the main site's top bar for the pages (scripts/chrome.ts)
await import('./chrome')
