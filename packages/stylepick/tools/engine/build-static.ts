// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/engine/build-static.ts — the static style data the app fetches (docs/spec/stylepick.md
 * 5.8.11): `dist/static/<hash>/option/<item>/<id>.json` (each option), the picker's
 * `dist/static/<hash>/picker/{browse,search,style-names}-<lang>.json`, `dist/static/files.txt`, and
 * `src/engine/data-hash.ts`. The hash covers every file, so new data never meets an old cache.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { defaultsOf } from '../../src/engine/data'
import { optionValues } from '../../src/engine/resolve'
import { stylePath } from '../../src/engine/paths'
import { LANGS } from '@gladoffice/i18n'
import { ITEMS } from '../../src/items/types'
import { packBrowse, packSearch } from '../../src/picker/pack'
import { browseData, searchData } from '../picker/data'
import { BRIEF_BUCKETS, BRIEF_LANGS, briefBucket } from '../../src/picker/brief'
import { DESCRIPTION_SERVED } from '../../src/picker/descriptions'
import { toTraditional } from '../picker/traditional'
import { briefText } from '../brief/brief'
import { promptData } from '../prompts/data'
import { styleFields, type StyleFields } from '../prompts/fields'
import type { StylePromptData } from '../../src/prompt/style-prompt'
import { PROMPT_DATA_LANGS } from '../../src/prompt'
import type { DataLang } from '../../src/core/i18n'
import { ROOT, readJson } from '../lib/data'
import { loadItem } from '../lib/items'
import { readNever } from '../lib/never'

const fileName = (id: string) => id.replace(/:/g, '~')

/** The hash of the files, by their paths below the hash folder. */
export function dataHash(files: Map<string, string>): string {
  const h = createHash('sha256')
  for (const [path, content] of [...files].sort(([a], [b]) => a.localeCompare(b)))
    h.update(path.slice(path.indexOf('/') + 1))
      .update('\0')
      .update(content)
      .update('\0')
  return h.digest('hex').slice(0, 12)
}

/** One option's file content, as `option/<item>/<id>.json` holds it. */
export const optionFile = (item: (typeof ITEMS)[number], id: string): string =>
  JSON.stringify({ id, values: optionValues(item, id) })

/** Each style's own option of every item, for Start blank (5.8.13), in 64 buckets, by path below the hash. */
export function styleBuckets(): Map<string, string> {
  const buckets = new Map<string, Record<string, Record<string, string>>>()
  for (const { id } of readJson<{ id: string }[]>('data/styles.json')) {
    const defaults = defaultsOf(id)
    if (!defaults) continue
    const path = stylePath(id).slice(stylePath(id).indexOf('/') + 1)
    const items = Object.fromEntries(ITEMS.map((item) => [item, defaults[item][0]!]))
    buckets.set(path, { ...(buckets.get(path) ?? {}), [id]: items })
  }
  return new Map(
    [...buckets]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, styles]) => [path, JSON.stringify(styles)]),
  )
}

/** Every static file, keyed by `<hash>/…`. */
export function staticFiles(): Map<string, string> {
  const plain = new Map<string, string>()
  for (const item of ITEMS) {
    const ids = (loadItem<unknown>(item, ROOT) ?? []).map((o) => o.id)
    if (item === 'colour')
      ids.push(...readJson<{ id: string }[]>('data/items/style-colours.json').map((o) => o.id))
    for (const id of ids) plain.set(`option/${item}/${fileName(id)}.json`, optionFile(item, id))
  }
  for (const [path, content] of styleBuckets()) plain.set(path, content)
  // the never lists for design_check's style check (4.5), one small file
  plain.set('never.json', JSON.stringify(readNever(ROOT)))
  // the picker's files, one browse and one search file per interface language (7.1), and
  // the style names alone for a template preview's Style row (style id → name)
  for (const lang of LANGS) {
    const data = browseData(lang)
    plain.set(`picker/browse-${lang}.json`, JSON.stringify(packBrowse(data)))
    plain.set(
      `picker/style-names-${lang}.json`,
      JSON.stringify(Object.fromEntries(data.styles.map((s) => [s.id, s.name]))),
    )
    plain.set(`picker/search-${lang}.json`, JSON.stringify(packSearch(searchData(lang))))
  }
  // style briefs for the AI (8), 32 buckets per language
  for (const lang of BRIEF_LANGS) {
    const buckets = new Map<number, Record<string, string>>()
    for (const { id } of readJson<{ id: string }[]>('data/styles.json'))
      if (defaultsOf(id)) {
        const b = briefBucket(id)
        buckets.set(b, { ...(buckets.get(b) ?? {}), [id]: briefText(id, lang) })
      }
    for (const [b, briefs] of [...buckets].sort(([a], [c]) => a - c))
      plain.set(`brief/${lang}/${String(b).padStart(2, '0')}.json`, JSON.stringify(briefs))
  }
  // style prompt data (8.1), bucketed like the briefs, in every site language; the numeric
  // prompt fields, the same in every language, once in their own buckets (8.1, Prompt fields)
  const styleIds = readJson<{ id: string }[]>('data/styles.json')
    .map((s) => s.id)
    .filter((id) => defaultsOf(id))
  // the never lists' sentences too go in buckets of their own per language, which keeps the
  // language buckets within their size (8.1, Final check)
  for (const lang of PROMPT_DATA_LANGS as readonly (DataLang | 'zh-TW')[]) {
    const buckets = new Map<number, Record<string, StylePromptData>>()
    const nevers = Array.from({ length: BRIEF_BUCKETS }, () => ({}) as Record<string, unknown>)
    for (const id of styleIds) {
      const b = briefBucket(id)
      const { area: _a, type: _t, never, ...data } = promptData(id, lang)
      buckets.set(b, { ...(buckets.get(b) ?? {}), [id]: data })
      if (never) nevers[b]![id] = never
    }
    for (const [b, data] of [...buckets].sort(([a], [c]) => a - c))
      plain.set(`prompt/${lang}/${String(b).padStart(2, '0')}.json`, JSON.stringify(data))
    nevers.forEach((n, i) =>
      plain.set(`never/${lang}/${String(i).padStart(2, '0')}.json`, JSON.stringify(n)),
    )
  }
  const fields = Array.from({ length: BRIEF_BUCKETS }, () => ({}) as Record<string, StyleFields>)
  for (const id of styleIds) {
    const f = styleFields(id)
    if (f.area || f.type) fields[briefBucket(id)]![id] = f
  }
  fields.forEach((f, i) =>
    plain.set(`fields/${String(i).padStart(2, '0')}.json`, JSON.stringify(f)),
  )
  // style descriptions (7.2), every bucket of every served language; zh-TW from zh
  for (const lang of DESCRIPTION_SERVED) {
    const source = join(ROOT, `data/descriptions/${lang === 'zh-TW' ? 'zh' : lang}.json`)
    const texts = existsSync(source)
      ? (JSON.parse(readFileSync(source, 'utf8')) as Record<string, string>)
      : {}
    const buckets = Array.from({ length: BRIEF_BUCKETS }, () => ({}) as Record<string, string>)
    for (const id of Object.keys(texts).sort())
      buckets[briefBucket(id)]![id] = lang === 'zh-TW' ? toTraditional(texts[id]!) : texts[id]!
    buckets.forEach((b, i) =>
      plain.set(`describe/${lang}/${String(i).padStart(2, '0')}.json`, JSON.stringify(b)),
    )
  }
  const hash = dataHash(new Map([...plain].map(([p, c]) => [`x/${p}`, c])))
  return new Map([...plain].map(([p, c]) => [`${hash}/${p}`, c]))
}

if (import.meta.main) {
  const files = staticFiles()
  const hash = dataHash(files)
  const out = join(ROOT, 'dist/static')
  rmSync(out, { recursive: true, force: true })
  for (const [path, content] of files) {
    mkdirSync(dirname(join(out, path)), { recursive: true })
    writeFileSync(join(out, path), content)
  }
  writeFileSync(join(out, 'files.txt'), [...files.keys()].sort().join('\n') + '\n')
  writeFileSync(
    join(ROOT, 'src/engine/data-hash.ts'),
    `// SPDX-License-Identifier: Apache-2.0\n// Written by tools/engine/build-static.ts: the hash of the static style data.\nexport const DATA_HASH = '${hash}'\n`,
  )
  console.log(`wrote ${files.size} files under dist/static/${hash}/`)
}
