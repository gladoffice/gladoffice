// SPDX-License-Identifier: MIT
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** Build tools and the CLI read category metadata without a monolithic catalogue. */
export function readCatalog(root) {
  return (
    readdirSync(join(root, 'src/catalog'))
      // `<category>.json` only: `<category>.<lang>.json` holds names (writeCatalog)
      .filter((file) => /^[a-z-]+\.json$/.test(file))
      .sort()
      .flatMap((file) => JSON.parse(readFileSync(join(root, 'src/catalog', file), 'utf8')))
      .sort((a, b) => (a.id < b.id ? -1 : 1))
  )
}

/**
 * `names` (optional): language → template id → name, for CATALOGUE_NAME_LANGS. Each
 * category gets `catalog/<category>.<lang>.json`; Home's shelf candidates carry them
 * in their `i18n`, since Home reads no category file.
 */
export function writeCatalog(root, metas, extras, lexicon, names) {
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
    for (const [lang, table] of Object.entries(names ?? {})) {
      const own = Object.fromEntries(
        index.flatMap((m) => (table[m.id] ? [[m.id, table[m.id]]] : [])),
      )
      if (Object.keys(own).length) write(`catalog/${category}.${lang}.json`, own)
    }
    const data = Object.fromEntries(index.map((m) => [m.id, extras[m.id]]))
    write(`search/${category}.json`, { extras: data })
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
  // The lexicon, one shard per language for every category (`search/lexicon.<lang>.json`),
  // keeps only concepts whose English words all occur in the catalogue: a concept no
  // template can match (a style nobody uses yet) only costs bytes.
  const text = JSON.stringify([metas, extras])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
  const known = new Map()
  const matches = (concept) => {
    if (!known.has(concept))
      known.set(
        concept,
        concept.split(/[\s-]+/).every((word) => text.includes(word)),
      )
    return known.get(concept)
  }
  for (const file of readdirSync(join(root, 'src/search')))
    if (/^lexicon(\..+)?\.json$/.test(file)) rmSync(join(root, 'src/search', file))
  for (const [lang, shard] of Object.entries(lexicon))
    write(
      `search/lexicon.${lang}.json`,
      Object.fromEntries(Object.entries(shard).filter(([concept]) => matches(concept))),
    )
  write('lexicon-langs.json', Object.keys(lexicon).sort())
  write(
    'shelf.json',
    metas
      .filter((m) => shelf.has(m.id))
      .map((m) => {
        const i18n = { ...m.i18n }
        for (const [lang, table] of Object.entries(names ?? {}))
          if (table[m.id]) i18n[lang] = { name: table[m.id] }
        return { ...m, i18n }
      }),
  )
}
