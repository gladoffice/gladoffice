// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
// The package's own template files for dev servers and unit tests, which have no built
// templates folder. Reached only through import() behind a build-time constant, so no
// build includes it (docs/spec/architecture.md, Templates; check-web-build).
import type { Template } from '@gladoffice/artboard'
import { resolveAssetRefs } from './assets'
import type { TemplateTranslation } from '../scripts/translations-core.mjs'

const loaders = import.meta.glob('../templates/*.json') as Record<
  string,
  () => Promise<{ default: Template }>
>

const byId = new Map<string, () => Promise<{ default: Template }>>()
for (const [path, load] of Object.entries(loaders)) {
  const id = path
    .split('/')
    .pop()!
    .replace(/\.json$/, '')
  byId.set(id, load)
}

// Every shipped asset as a bundled URL (eager: only URL strings, no image bytes)
const urls = import.meta.glob('../assets/img/*.{webp,svg,png,jpg}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const byName = new Map(Object.entries(urls).map(([path, url]) => [path.split('/').pop()!, url]))

/** Full template content (code-split per template), asset refs resolved */
export async function loadBundled(id: string): Promise<Template> {
  const load = byId.get(id)
  if (!load) throw new Error(`Unknown template: ${id}`)
  const mod = await load()
  return resolveAssetRefs(mod.default, (name) => byName.get(name))
}

// Translation shards (scripts/build-translations.mjs writes them; code-split per shard)
const shards = import.meta.glob('../generated/translations/*/*.json') as Record<
  string,
  () => Promise<{ default: Record<string, TemplateTranslation> }>
>

/** One shard of a language's translations, or null when the language has none there. */
export async function loadBundledShard(
  lang: string,
  shard: string,
): Promise<Record<string, TemplateTranslation> | null> {
  const load = shards[`../generated/translations/${lang}/${shard}.json`]
  return load ? (await load()).default : null
}
