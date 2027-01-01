// SPDX-License-Identifier: MIT
// The Home template strip's rotation (docs/spec/shell.md, Home › Templates › Home strip),
// shared by the catalogue build (catalog-files.mjs) and the shell (src/index.ts). Plain
// JavaScript without Node imports, so the browser bundle can load it too.

/** The strip's categories, one card each, in this order. */
export const SHELF_CATEGORIES = [
  'presentation',
  'website',
  'mobile-app',
  'flyer',
  'resume',
  'invitation',
  'infographic',
  'poster',
  'business-card',
  'social-story',
  'certificate',
  'social-post',
]

/**
 * The strip's fixed vertical video example, right after the mobile app card, the same every
 * day and in every language (shell.md, Home strip; owner decision, 2026-11-20).
 */
export const SHELF_VIDEO = 'mobile-video-were-engaged-g35310'

/**
 * The strip's cards `items` with the video example (`SHELF_VIDEO`, from `candidates`) right
 * after the mobile app card, or last without one; unchanged when no candidate is that
 * template.
 */
export function withShelfVideo(items, candidates) {
  const video = candidates.find((meta) => meta.id === SHELF_VIDEO)
  if (!video) return items
  const at = items.findIndex((meta) => meta.category === 'mobile-app')
  const before = at < 0 ? items.length : at + 1
  return [...items.slice(0, before), video, ...items.slice(before)]
}

/** How many templates take turns on each category's card, one a day. */
export const SHELF_POOL = 15

/**
 * The local day Lighthouse measures (tools/lighthouse-pages.mjs): its first card has a picture
 * over the whole page, which is then Home's largest paint, the hard case.
 */
export const MEASURED_DAY = '2026-12-31T12:00:00'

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
 * seven tiers of shell.md (featured, with artwork, ready to edit; the visitor's language
 * before any; then everything else), each in id-hash order, so the
 * order of `index` does not matter. The same order as `pickShelf`
 * (packages/artboard/src/gallery/shelves.ts); shelf-core.test.ts checks they agree.
 */
export function shelfPool(index, locale, size, curated = []) {
  const want = locale.split('-')[0]
  const featured = new Set(curated)
  const tier = (meta) => {
    const kind = featured.has(meta.id) ? 0 : (meta.images ?? 0) > 0 ? 1 : !meta.photos ? 2 : -1
    if (kind < 0) return 6
    return (meta.lang === want ? 0 : 3) + kind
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
