// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import type { CanvasElement, Page } from '@gladoffice/artboard'

// Every shipped asset as a bundled URL (eager: only URL strings, no image bytes)
const urls = import.meta.glob('../assets/img/*.{webp,svg,png,jpg}', {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>

const byName = new Map(Object.entries(urls).map(([path, url]) => [path.split('/').pop()!, url]))

export function assetUrl(name: string): string | undefined {
  return byName.get(name)
}

function visit(els: CanvasElement[], fn: (el: CanvasElement & { type: 'image' }) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    else if (el.type === 'group') visit(el.children, fn)
  }
}

/** Copy of `t` with `asset:<file>` image sources resolved to loadable URLs */
export function resolveAssetRefs<T extends { pages: Page[] }>(
  t: T,
  urlFor: (name: string) => string | undefined = assetUrl,
): T {
  const copy = JSON.parse(JSON.stringify(t)) as T
  for (const p of copy.pages)
    visit(p.elements, (el) => {
      if (el.src.startsWith('asset:')) el.src = urlFor(el.src.slice('asset:'.length)) ?? ''
    })
  return copy
}
