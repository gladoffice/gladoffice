// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
// The package's own template files for dev servers and unit tests, which have no built
// templates folder. Reached only through import() behind a build-time constant, so no
// build includes it (docs/spec/architecture.md, Templates; check-web-build).
import type { Template } from '@gladoffice/artboard/model'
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

// Every shipped asset's bundled URL, loaded only for the pictures a template uses: an
// eager glob made the first load import every one of the thousands of pictures
// (and a video template's sound file, template-semantics.md, Sound file)
const urls = import.meta.glob<string>('../assets/img/*.{webp,svg,png,jpg,mp3}', {
  query: '?url',
  import: 'default',
})

const byName = new Map(Object.entries(urls).map(([path, url]) => [path.split('/').pop()!, url]))

/** Full template content (code-split per template), asset refs resolved */
export async function loadBundled(id: string): Promise<Template> {
  const load = byId.get(id)
  if (!load) throw new Error(`Unknown template: ${id}`)
  const template = (await load()).default
  const names = new Set<string>()
  resolveAssetRefs(template, (name) => void names.add(name))
  const found = new Map(
    await Promise.all([...names].map(async (name) => [name, await byName.get(name)?.()] as const)),
  )
  return resolveAssetRefs(template, (name) => found.get(name))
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
