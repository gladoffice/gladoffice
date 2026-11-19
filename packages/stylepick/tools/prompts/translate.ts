// SPDX-License-Identifier: Apache-2.0
/**
 * Translation jobs for the style prompts (docs/spec/stylepick.md 8.1, Style data translations;
 * styles-site.md, Prompt, Design guide). This script never translates: it writes jobs, then
 * checks and merges what translators wrote.
 *
 *   bun tools/prompts/translate.ts export [--dir D] [--lang de,fr] [--size 32000]
 *   bun tools/prompts/translate.ts merge [--dir D] [--lang de,fr]
 *   bun tools/prompts/translate.ts stale     what to retranslate (exit 1 when anything is stale)
 *
 * `export` writes `<D>/jobs/<lang>/NN.json` (the missing or stale style data fields, about
 * `size` characters of English each) and `<D>/jobs/<lang>/guide.json` (the styles site's design
 * guide, rules, their headings, the closing review request, the short-guide label and the video
 * motion guide with its heading), each `{ lang, language, output,
 * items: [{ id, en: { field: English }, source: { field: hash } }] }`; translators write the
 * `output` file, `{ [id]: { field: translation } }`. `merge` checks every field
 * (`checkTranslation`) and writes those that pass: data-only languages' fragments
 * (`ai/prompts/<lang>/`), the authored languages' image patterns, `apps/styles-site/src/
 * guides/<lang>.json`, `guides/motion/<lang>.json` and the label in `apps/styles-site/src/i18n/<lang>.ts`. zh-TW is never
 * translated: run `node tools/zh-tw.mjs` after merging zh. D defaults to `../tmp/translate-all`
 * next to the checkout.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { DESIGN_GUIDE } from '@gladoffice/artboard/agent/design-guide'
import { DESIGN_RULES } from '@gladoffice/artboard/agent/design-rules'
import { VIDEO_MOTION_NEUTRAL_SOURCE } from '@gladoffice/artboard/agent/video-motion-guide'
import {
  GUIDE_KEYS,
  GUIDE_TITLES,
  MOTION_KEYS,
  REVIEW_REQUEST,
  rulesText,
  type GuideKey,
  type GuideTranslation,
} from '../../src/prompt/guide-source'
import { DATA_LANGS, DATA_ONLY_LANGS, type DataLang } from '../../src/core/i18n'
import { headingsOf, requiredSections, type Fragment } from '../../src/core/fragments'
import { ROOT, readJson } from '../lib/data'
import {
  FRAGMENT_ROOT,
  fieldOf,
  loadFragments,
  parseFragment,
  type FragmentField,
} from '../lib/fragments'
import { LANG_NAMES } from '../lib/lang-names'
import {
  checkTranslation,
  familyPattern,
  normalise,
  pendingUnits,
  plain,
  sourceHash,
  staleFields,
  type Unit,
} from './translate-core'

const REPO = resolve(ROOT, '../..')
const SITE = join(REPO, 'apps/styles-site/src')
/** the languages translated: every data language but English (zh-TW is generated) */
const LANGS = DATA_LANGS.filter((l) => l !== 'en')
// Family names that are also ordinary words or places, which a translation may rightly change.
const WORDS = new Set(
  'Play Forum Prompt Cookie Assistant Outfit Bitter Cabin Satisfy Commissioner Anybody Epilogue Cairo Sofia Eater Lobster Chewy Mali Hind Coda Italiana Geist Virgil Rye Jua'.split(
    ' ',
  ),
)

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? undefined : process.argv[i + 1]
}
const dir = () => resolve(arg('dir') ?? join(REPO, '../tmp/translate-all'))
const langs = (): DataLang[] => {
  const only = arg('lang')?.split(',')
  return only ? LANGS.filter((l) => only.includes(l)) : LANGS
}

/** the English of the styles site's design texts, by guide key */
export const guideEnglish = (): Record<GuideKey, string> => ({
  guideTitle: GUIDE_TITLES.guide,
  guide: DESIGN_GUIDE,
  rulesTitle: GUIDE_TITLES.rules,
  rules: rulesText(DESIGN_RULES),
  review: REVIEW_REQUEST,
  label: readDictionary('en').match(LABEL)![2]!.slice(1, -1).replace(/\\'/g, "'"),
  motionTitle: GUIDE_TITLES.motion,
  motion: VIDEO_MOTION_NEUTRAL_SOURCE,
})

/** the guide files: the design texts, and the motion guide in a file of its own */
const GUIDE_DIRS = [join(SITE, 'guides'), join(SITE, 'guides', 'motion')]
const dirOf = (key: GuideKey) => GUIDE_DIRS[MOTION_KEYS.includes(key) ? 1 : 0]!
const readFile = (path: string): GuideTranslation | undefined =>
  existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as GuideTranslation) : undefined
/** a language's guide items from both files */
const readGuide = (lang: string): GuideTranslation | undefined => {
  const [own, motion] = GUIDE_DIRS.map((d) => readFile(join(d, `${lang}.json`)))
  return own || motion
    ? { ...own, ...motion, source: { ...own?.source, ...motion?.source } }
    : undefined
}
const LABEL = /^(\s*promptShortGuide: )('(?:[^'\\]|\\.)*'),?$/m
const readDictionary = (lang: string) => readFileSync(join(SITE, 'i18n', `${lang}.ts`), 'utf8')

/** the guide items a language still needs: missing, or made from other English */
export function guideUnit(lang: string): Unit | null {
  const own = readGuide(lang)
  const english = guideEnglish()
  const unit: Unit = { id: 'guide', en: {}, source: {} }
  for (const key of GUIDE_KEYS) {
    const hash = sourceHash(english[key])
    if (own?.source[key] === hash) continue
    unit.en[key] = english[key]
    unit.source[key] = hash
  }
  return Object.keys(unit.en).length ? unit : null
}

/** the stale items of every guide file: translated from English that has changed since */
export function staleGuides(): string[] {
  const english = guideEnglish()
  return GUIDE_DIRS.filter((d) => existsSync(d)).flatMap((dirPath) =>
    readdirSync(dirPath)
      .filter((f) => f.endsWith('.json'))
      .flatMap((f) => {
        const own = JSON.parse(readFileSync(join(dirPath, f), 'utf8')) as GuideTranslation
        return Object.entries(own.source)
          .filter(([key, hash]) => hash !== sourceHash(english[key as GuideKey] ?? ''))
          .map(([key]) => `${f.replace(/\.json$/, '')} guide#${key}`)
      }),
  )
}

const shardChars = (u: Unit) => Object.values(u.en).reduce((n, t) => n + t.length, 0)

function exportJobs() {
  const map = loadFragments(ROOT, DATA_LANGS)
  const size = Number(arg('size') ?? 32000)
  const rows: string[] = []
  for (const lang of langs()) {
    const jobs = join(dir(), 'jobs', lang)
    rmSync(jobs, { recursive: true, force: true })
    mkdirSync(jobs, { recursive: true })
    const shards: Unit[][] = []
    // a style's name as the site shows it in that language, for the translator to use
    const names = readJson<Record<string, string[]>>(`data/names/${lang}.json`)
    for (const pending of pendingUnits(map, lang)) {
      const style = pending.id.startsWith('style/') && names[pending.id.slice(6)]?.[0]
      const unit = style
        ? { id: pending.id, localName: style, en: pending.en, source: pending.source }
        : pending
      const last = shards.at(-1)
      if (last && last.reduce((n, u) => n + shardChars(u), 0) + shardChars(unit) <= size)
        last.push(unit)
      else shards.push([unit])
    }
    const write = (name: string, items: Unit[]) =>
      writeFileSync(
        join(jobs, `${name}.json`),
        JSON.stringify(
          {
            lang,
            language: LANG_NAMES[lang],
            output: join(dir(), 'out', lang, `${name}.json`),
            items,
          },
          null,
          1,
        ) + '\n',
      )
    shards.forEach((items, i) => write(String(i).padStart(2, '0'), items))
    const guide = guideUnit(lang)
    if (guide) write('guide', [guide])
    const chars = shards.flat().reduce((n, u) => n + shardChars(u), 0)
    rows.push(
      `| ${lang} | ${LANG_NAMES[lang]} | ${shards.length} | ${chars.toLocaleString('en')} | ${guide ? shardChars(guide).toLocaleString('en') : '-'} |`,
    )
  }
  const table = [
    '| lang | language | data shards | English characters | guide job characters |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n')
  writeFileSync(join(dir(), 'jobs', 'shards.md'), table + '\n')
  console.log(table)
}

/** a fragment file of a data-only language: front matter, then the sections it holds */
function fragmentText(dim: string, id: string, f: Partial<Fragment>, lang: DataLang): string {
  const fm = [`id: ${id}`, `dimension: ${dim}`]
  if (f.name) fm.push(`name: ${JSON.stringify(f.name)}`)
  if (f.summary) fm.push(`summary: ${JSON.stringify(f.summary)}`)
  fm.push(`source: ${JSON.stringify(f.source ?? {})}`)
  const heads = headingsOf(lang)
  const order = requiredSections({
    dimension: dim as Fragment['dimension'],
    tier: 'full',
    copyVoice: true,
  })
  const sections = [...(f.sections ?? [])].sort(
    (a, b) => order.indexOf(a.key) - order.indexOf(b.key),
  )
  return `---\n${fm.join('\n')}\n---\n${sections.map((s) => `\n## ${heads[s.key]}\n${s.body}\n`).join('')}`
}

/** a fragment with one field set (sections keep their order; a new one goes last) */
function setField(f: Partial<Fragment>, field: FragmentField, text: string, lang: DataLang) {
  if (field === 'name' || field === 'summary') f[field] = text
  else {
    const body = field === 'prompt' ? `\`${text}\`` : text
    const sections = (f.sections ??= [])
    const at = sections.find((s) => s.key === field)
    if (at) at.body = body
    else sections.push({ key: field, heading: headingsOf(lang)[field], body })
  }
}

/** an authored language's fragment with its image pattern and that pattern's source replaced */
function setAuthoredPrompt(text: string, lang: DataLang, pattern: string, hash: string): string {
  const heading = headingsOf(lang).prompt
  const end = text.indexOf('---', 3)
  const fm = text.slice(0, end)
  const source = { ...(parseFragment(text, lang).source ?? {}), prompt: hash }
  const line = `source: ${JSON.stringify(source)}\n`
  const head = /^source: .*\n/m.test(fm) ? fm.replace(/^source: .*\n/m, line) : fm + line
  const body = text
    .slice(end)
    .replace(
      new RegExp(
        `(\\n## ${heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n)[\\s\\S]*?(?=\\n## |\\s*$)`,
      ),
      (_, h: string) => `${h}\`${pattern}\`\n`,
    )
  return head + body.replace(/\s*$/, '\n')
}

function merge() {
  const map = loadFragments(ROOT, DATA_LANGS)
  const families = familyPattern(
    Object.keys(
      readJson<{ families: Record<string, unknown> }>('../fonts/hosted/manifest.json').families,
    ).filter((f) => !WORDS.has(f)),
  )
  for (const lang of langs()) {
    const jobs = join(dir(), 'jobs', lang)
    if (!existsSync(jobs)) continue
    let merged = 0
    const problems: string[] = []
    for (const name of readdirSync(jobs)
      .filter((n) => /^(?:\d+|guide)\.json$/.test(n))
      .sort()) {
      const job = JSON.parse(readFileSync(join(jobs, name), 'utf8')) as {
        output: string
        items: Unit[]
      }
      if (!existsSync(job.output)) {
        problems.push(`${name}: no output yet (${job.output})`)
        continue
      }
      let out: Record<string, Record<string, unknown>>
      try {
        out = JSON.parse(readFileSync(job.output, 'utf8'))
      } catch (e) {
        problems.push(`${name}: output is not JSON (${(e as Error).message})`)
        continue
      }
      const ids = new Set(job.items.map((u) => u.id))
      for (const id of Object.keys(out))
        if (!ids.has(id)) problems.push(`${name}: unknown id ${id}`)
      const english = name === 'guide.json' ? guideEnglish() : null
      const absent = job.items.filter((u) => !out[u.id]).length
      if (absent)
        problems.push(`${name}: ${absent} of ${job.items.length} item(s) not in the output`)
      for (const unit of job.items) {
        const got = out[unit.id]
        if (!got) continue
        for (const key of Object.keys(got))
          if (!(key in unit.en)) problems.push(`${unit.id}: unknown field ${key}`)
        const ok: Record<string, string> = {}
        for (const [field, en] of Object.entries(unit.en)) {
          // the English must still be what the job was made from
          const now = english
            ? english[field as GuideKey]
            : plain(
                field as FragmentField,
                fieldOf(map.get(`en/${unit.id}`), field as FragmentField),
              )
          if (sourceHash(now ?? '') !== unit.source[field]) {
            problems.push(`${unit.id}#${field}: the English changed since the export; export again`)
            continue
          }
          const text = typeof got[field] === 'string' ? normalise(lang, got[field]) : got[field]
          const errs = checkTranslation(lang, field, en, text, families)
          if (errs.length) problems.push(`${unit.id}#${field}: ${errs.join('; ')}`)
          else ok[field] = text as string
        }
        if (!Object.keys(ok).length) continue
        merged += Object.keys(ok).length
        if (english) writeGuide(lang, ok, unit.source)
        else writeFragment(map, lang, unit.id, ok, unit.source)
      }
    }
    console.log(`${lang}: ${merged} field(s) merged`)
    for (const p of problems) console.log(`  ! ${p}`)
  }
  console.log('Then: node tools/zh-tw.mjs (after zh), and update the prompt snapshots (README).')
}

function writeFragment(
  map: Map<string, Fragment>,
  lang: DataLang,
  key: string,
  ok: Record<string, string>,
  source: Record<string, string>,
) {
  const [dim, id] = key.split('/') as [string, string]
  const path = join(ROOT, FRAGMENT_ROOT, lang, dim, `${id}.md`)
  if (!(DATA_ONLY_LANGS as readonly string[]).includes(lang)) {
    // an authored language translates only its image pattern
    writeFileSync(
      path,
      setAuthoredPrompt(readFileSync(path, 'utf8'), lang, ok.prompt!, source.prompt!),
    )
    return
  }
  const own: Partial<Fragment> = structuredClone(map.get(`${lang}/${key}`) ?? {})
  for (const [field, text] of Object.entries(ok)) setField(own, field as FragmentField, text, lang)
  own.source = { ...own.source, ...Object.fromEntries(Object.keys(ok).map((f) => [f, source[f]!])) }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, fragmentText(dim, id, own, lang))
  map.set(`${lang}/${key}`, parseFragment(readFileSync(path, 'utf8'), lang))
}

function writeGuide(lang: string, ok: Record<string, string>, source: Record<string, string>) {
  const own: GuideTranslation = readGuide(lang) ?? { source: {} }
  for (const [key, text] of Object.entries(ok) as [GuideKey, string][]) {
    own.source[key] = source[key]!
    if (key === 'label') {
      const path = join(SITE, 'i18n', `${lang}.ts`)
      const quoted = `'${text.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
      writeFileSync(
        path,
        readDictionary(lang).replace(LABEL, (_, head: string) => `${head}${quoted},`),
      )
    } else own[key] = text
  }
  // each file holds its own items: the design texts (and the label's hash), the motion guide
  for (const dirPath of GUIDE_DIRS) {
    const keys = GUIDE_KEYS.filter((k) => dirOf(k) === dirPath)
    const sorted: GuideTranslation = {
      source: Object.fromEntries(keys.filter((k) => own.source[k]).map((k) => [k, own.source[k]!])),
    }
    if (!Object.keys(sorted.source).length) continue
    for (const key of keys) if (key !== 'label' && own[key]) sorted[key] = own[key]
    const path = join(dirPath, `${lang}.json`)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(sorted, null, 2) + '\n')
  }
}

function stale(): number {
  const map = loadFragments(ROOT, DATA_LANGS)
  let n = 0
  for (const lang of LANGS) {
    const list = staleFields(map, lang)
    const missing =
      pendingUnits(map, lang).reduce((k, u) => k + Object.keys(u.en).length, 0) - list.length
    n += list.length
    console.log(`${lang}: ${list.length} stale, ${missing} not yet translated`)
    for (const s of list) console.log(`  ${s}`)
  }
  const guides = staleGuides()
  n += guides.length
  for (const g of guides) console.log(`  ${g}`)
  if (n) console.log(`Retranslate: bun tools/prompts/translate.ts export, translate, then merge.`)
  return n
}

if (import.meta.main) {
  const cmd = process.argv[2]
  if (cmd === 'export') exportJobs()
  else if (cmd === 'merge') merge()
  else if (cmd === 'stale') process.exit(stale() ? 1 : 0)
  else {
    console.error('usage: export | merge | stale [--dir D] [--lang l,…]')
    process.exit(2)
  }
}
