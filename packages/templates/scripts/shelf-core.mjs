// SPDX-License-Identifier: MIT
// The Home template strip's rotation (docs/spec/shell.md, Home › Templates › Home strip),
// shared by the catalogue build (catalog-files.mjs) and the shell (src/index.ts). Plain
// JavaScript without Node imports, so the browser bundle can load it too.

/** The strip's categories, one card each, in this order. */
export const SHELF_CATEGORIES = [
  'presentation',
  'website',
  'mobile-app',
  'social-post',
  'poster',
  'flyer',
  'resume',
  'invitation',
  'infographic',
  'business-card',
  'social-story',
  'certificate',
]

/** How many templates take turns on each category's card, one a day. */
export const SHELF_POOL = 15

/** Interface languages (`zh-TW` shares the `zh` pool; packages/i18n). */
export const SHELF_LANGS = [
  'en',
  'zh',
  'zh-TW',
  'fr',
  'de',
  'es',
  'ja',
  'pt',
  'ar',
  'cs',
  'he',
  'hi',
  'id',
  'it',
  'ko',
  'ms',
  'nl',
  'pl',
  'ru',
  'th',
  'vi',
]

/** FNV-1a 32-bit of an id: the fixed pseudo-random order within a tier. */
function idHash(id) {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0
  return hash
}

/**
 * One category's pool for an interface language, from that category's `index`: the
 * thirteen tiers of shell.md (featured, with artwork, ready to edit; new before old; the
 * visitor's language before any; then everything else), each in id-hash order, so the
 * order of `index` does not matter. The same order as `pickShelf`
 * (packages/artboard/src/gallery/shelves.ts); shelf-core.test.ts checks they agree.
 */
export function shelfPool(index, locale, size, curated = []) {
  const want = locale.split('-')[0]
  const featured = new Set(curated)
  const tier = (meta) => {
    const kind = featured.has(meta.id) ? 0 : (meta.images ?? 0) > 0 ? 1 : !meta.photos ? 2 : -1
    if (kind < 0) return 12
    return (meta.lang === want ? 0 : 6) + (meta.author?.endsWith(' O') ? 3 : 0) + kind
  }
  return index
    .map((meta) => ({ meta, tier: tier(meta), hash: idHash(meta.id) }))
    .sort(
      (a, b) =>
        a.tier - b.tier ||
        a.hash - b.hash ||
        (a.meta.id < b.meta.id ? -1 : a.meta.id > b.meta.id ? 1 : 0),
    )
    .slice(0, size)
    .map(({ meta }) => meta)
}
