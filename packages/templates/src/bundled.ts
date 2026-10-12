// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
// Templates bundled into the build: development, tests, the CLI and the desktop app.
// Reached only through import(), so a build with a template site never includes it
// (docs/spec/architecture.md, Templates).
import type { Template } from '@gladoffice/artboard'
import { resolveAssetRefs } from './assets'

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
