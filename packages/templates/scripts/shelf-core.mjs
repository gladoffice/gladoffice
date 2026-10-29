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
export const SHELF_POOL = 10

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

/**
 * One category's pool for an interface language, from `index` in file-name order (the
 * catalogue build passes it so; template-semantics.md, Creation time): hand-picked ids first, then the
 * visitor's language with artwork, the visitor's language ready to edit, any language
 * with artwork, ready to edit, anything. The same order as `pickShelf`
 * (packages/artboard/src/gallery/shelves.ts); the catalogue test checks they agree.
 */
export function shelfPool(index, locale, size, curated = []) {
  const want = locale.split('-')[0]
  const rank = (meta) => (meta.lang === want ? 0 : !meta.lang || meta.lang === 'und' ? 1 : 2)
  const ranked = index
    .map((meta, i) => ({ meta, i }))
    .sort((a, b) => rank(a.meta) - rank(b.meta) || a.i - b.i)
    .map(({ meta }) => meta)
  const byId = new Map(index.map((meta) => [meta.id, meta]))
  const pool = []
  const used = new Set()
  const take = (meta) => {
    if (!meta || used.has(meta.id) || pool.length >= size) return
    used.add(meta.id)
    pool.push(meta)
  }
  for (const id of curated) take(byId.get(id))
  for (const ok of [
    (meta) => meta.lang === want && (meta.images ?? 0) > 0,
    (meta) => meta.lang === want && !meta.photos,
    (meta) => (meta.images ?? 0) > 0,
    (meta) => !meta.photos,
    () => true,
  ])
    for (const meta of ranked) if (ok(meta)) take(meta)
  return pool
}
