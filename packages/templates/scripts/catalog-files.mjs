// SPDX-License-Identifier: MIT
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Build tools and the CLI read category metadata without a monolithic catalogue. */
export function readCatalog(root) {
  return readdirSync(join(root, 'src/catalog'))
    .sort()
    .flatMap((file) => JSON.parse(readFileSync(join(root, 'src/catalog', file), 'utf8')))
    .sort((a, b) => (a.id < b.id ? -1 : 1))
}

export function writeCatalog(root, metas, extras, lexicon) {
  const write = (file, value) => writeFileSync(join(root, 'src', file), JSON.stringify(value))
  mkdirSync(join(root, 'src/catalog'), { recursive: true })
  mkdirSync(join(root, 'src/search'), { recursive: true })
  write(
    'index.json',
    metas.map(({ id, category, tr }) => ({ id, category, ...(tr ? { tr } : {}) })),
  )
  const shelf = new Map()
  for (const category of new Set(metas.map((m) => m.category))) {
    const index = metas.filter((m) => m.category === category)
    write(`catalog/${category}.json`, index)
    const data = Object.fromEntries(index.map((m) => [m.id, extras[m.id]]))
    // Keep concepts whose English words occur in the category's searchable fields.
    // Every word must occur; a common word alone must not copy an unrelated concept.
    const text = JSON.stringify([index, data])
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
    const relevant = Object.fromEntries(
      Object.entries(lexicon).filter(([concept]) =>
        concept.split(/[\s-]+/).every((word) => text.includes(word)),
      ),
    )
    write(`search/${category}.json`, { extras: data, lexicon: relevant })
    // The union of each language's first shelf pick; Home never loads category files.
    if (
      ![
        'presentation',
        'social-post',
        'poster',
        'flyer',
        'resume',
        'invitation',
        'infographic',
        'business-card',
        'website',
        'mobile-app',
        'social-story',
        'certificate',
      ].includes(category)
    )
      continue
    for (const lang of [
      'en',
      'zh',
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
    ]) {
      const rank = (meta) => (meta.lang === lang ? 0 : !meta.lang || meta.lang === 'und' ? 1 : 2)
      const ranked = [...index].sort((a, b) => rank(a) - rank(b))
      const pick =
        ranked.find((m) => m.lang === lang && m.images > 0) ??
        ranked.find((m) => m.lang === lang && !m.photos) ??
        ranked.find((m) => m.images > 0) ??
        ranked.find((m) => !m.photos) ??
        ranked[0]
      if (pick) shelf.set(pick.id, pick)
    }
  }
  write(
    'shelf.json',
    metas.filter((m) => shelf.has(m.id)),
  )
}
