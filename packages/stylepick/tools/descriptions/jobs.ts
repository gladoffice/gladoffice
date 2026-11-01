// SPDX-License-Identifier: Apache-2.0
/**
 * Style descriptions (docs/spec/stylepick.md 7.2): Codex shards that write, check and translate
 * the 2-3 sentence description of every style; this script only prepares the shards, merges
 * their outputs into `data/descriptions/<lang>.json` and checks them mechanically. It never
 * writes a description itself.
 *
 *   bun tools/descriptions/jobs.ts prepare write [--size 40]      styles without English text
 *   bun tools/descriptions/jobs.ts prepare check [--size 40] [--ids a,b]   English texts to check
 *   bun tools/descriptions/jobs.ts prepare translate --lang fr [--size 140]  missing in that language
 *   bun tools/descriptions/jobs.ts merge <write|check|translate-<lang>>
 *   bun tools/descriptions/jobs.ts check                          mechanical checks, exit 1 on errors
 *   bun tools/descriptions/jobs.ts missing                        ids without text, per language
 *
 * Shards go to `dist/descriptions/<stage>/` (`NN.input.json`, `NN.job.json`, the model writes
 * `NN.output.json`); `bash tools/descriptions/run.sh <stage dir> [parallel]` runs them.
 * A new style (or one whose text is missing) is filled by: prepare write, run, merge write,
 * prepare check, run, merge check, then prepare/run/merge translate for every language.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, readJson } from '../lib/data'
import { loadFragments } from '../lib/fragments'
import { DESCRIPTION_LANGS, type DescriptionLang } from '../../src/picker/descriptions'
import { checkDescription } from './check'

const LANG_NAMES: Record<DescriptionLang, string> = {
  en: 'English',
  fr: 'French',
  zh: 'Simplified Chinese',
  de: 'German',
  es: 'Spanish',
  ja: 'Japanese',
  ko: 'Korean',
  pt: 'Brazilian Portuguese (pt-BR)',
  it: 'Italian',
  ru: 'Russian',
  ar: 'Arabic',
  hi: 'Hindi',
  id: 'Indonesian',
  vi: 'Vietnamese',
  th: 'Thai',
  nl: 'Dutch',
  pl: 'Polish',
  cs: 'Czech',
  ms: 'Malay',
  he: 'Hebrew',
}
const MODEL = 'gpt-6.1-sol'
const EFFORT = 'xhigh'

interface Style {
  id: string
  family: string
  name: Record<string, string>
  tags: string[]
  prompt: string
  avoid?: string
  category: string
  era: string[]
  regions: string[]
  uses: string[]
}
interface Taxon {
  id: string
  name: Record<string, string>
  children?: Taxon[]
}

const dataPath = (lang: string) => `data/descriptions/${lang}.json`
function readDescriptions(lang: string): Record<string, string> {
  const p = join(ROOT, dataPath(lang))
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Record<string, string>) : {}
}
/** one entry per line, ids in code-point order, so a diff shows one style per line */
function writeDescriptions(lang: string, all: Record<string, string>) {
  const ids = Object.keys(all).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  const body = ids.map((id) => `${JSON.stringify(id)}: ${JSON.stringify(all[id])}`).join(',\n')
  writeFileSync(join(ROOT, dataPath(lang)), `{\n${body}\n}\n`)
}

const styles = () => readJson<Style[]>('data/styles.json')
const work = (stage: string) => join(ROOT, 'dist/descriptions', stage)

function categoryNames(): Map<string, string> {
  const out = new Map<string, string>()
  for (const l1 of readJson<{ categories: Taxon[] }>('data/taxonomy.json').categories)
    for (const l2 of l1.children ?? [])
      out.set(`${l1.id}/${l2.id}`, `${l1.name.en} / ${l2.name.en}`)
  return out
}

/** what the writer and the checker see about a style: only the repository's own data */
function styleFacts(
  s: Style,
  cats: Map<string, string>,
  fragments: ReturnType<typeof loadFragments>,
  keywords: Record<string, string[]>,
  stills: Map<string, string>,
) {
  const f = fragments.get(`en/style/${s.id}`)
  const section = (key: string) => f?.sections.find((x) => x.key === key)?.body ?? ''
  return {
    id: s.id,
    name: s.name.en,
    nameZh: s.name.zh,
    family: s.family,
    category: cats.get(s.category) ?? s.category,
    era: s.era,
    regions: s.regions,
    uses: s.uses,
    tags: s.tags,
    summary: f?.summary ?? '',
    howItWorks: section('how'),
    avoid: section('avoid') || s.avoid || '',
    keywords: (keywords[s.id] ?? []).slice(0, 12),
    stylePrompt: s.prompt,
    showcasePicturePrompt: stills.get(s.id) ?? '',
  }
}

function stillPrompts(): Map<string, string> {
  const manifest =
    readJson<{ style: string; theme: string; prompt: string }[]>('stimuli/manifest.json')
  // the style half of the picture prompt; the subject half is the same still life everywhere
  return new Map(
    manifest
      .filter((m) => m.theme === 'still')
      .map((m) => [m.style, m.prompt.split(/ Subject: /)[0]!.slice(0, 900)]),
  )
}

const WRITE_RULES = `You write the short description of visual styles for GladOffice's style picker, the window where a
person browses about 1,100 styles to filter design templates. Each description is shown under the
style's name and pictures.

For every style in input.json write ONE English description:
- 2 or 3 plain sentences, 160 to 420 characters in all.
- Sentence 1: what it looks like: forms, colours, materials or medium, typical marks and motifs.
- Then, if it is a movement, tradition, craft or period: where and when it comes from (region,
  people or craft named correctly, century or decade). For a regional or folk style name the
  region and the craft precisely (for example "block-printed cotton from Rajasthan"), never a
  vague "exotic" or "ethnic". For a generic medium or mood, skip the origin.
- Last: what it suits (kinds of documents, subjects or occasions), concretely.
- Neutral and factual, like a good museum label: no marketing ("stunning", "perfect for",
  "elevate"), no second person, no exclamation marks, no brand, company, product or living
  artist names, no quotation of the style name in quotes. Do not start with the style's name
  or "This style". Do not repeat the name more than once.
- Use only facts you are sure of. The data given (summary, how it works, keywords, prompts) is
  how the repository renders the style; prefer it, and when it is silent on history say less
  rather than guess. Never invent dates, places, makers or meanings. Respect sacred and
  ceremonial traditions: describe the visual craft, do not claim ritual meaning.
- British spelling (colour, centre), plain words, no semicolons chains, no lists, no line breaks.

Write output.json: one JSON object, { "<style id>": "<description>", ... }, every id of
input.json exactly once, nothing else. Do not touch any other file.`

const CHECK_RULES = `You check the short descriptions of visual styles for GladOffice's style picker. input.json holds,
per style, the repository's own data (summary, how it works, keywords, picture prompts, era,
regions, category) and the English description another model wrote ("description").

For every style decide:
- Is every factual claim correct (origin, region, people, craft, period, materials, typical
  motifs)? Is anything invented, doubtful, too specific to verify, or contradicting the data?
- Does it follow the rules: 2 or 3 plain sentences, 160 to 420 characters, what it looks like,
  origin when it is a movement or tradition, what it suits; neutral, no marketing, no second
  person, no brand, company, product or living artist names; British spelling; not starting
  with the style's name or "This style".

Write output.json: one JSON object with every id of input.json exactly once:
{ "<id>": { "ok": true } } when it is right, or
{ "<id>": { "ok": false, "issue": "<what is wrong, one sentence>", "fix": "<the corrected
description, same rules>", "doubt": "<only if a fact stays uncertain even after the fix: what a
person should verify>" } }.
A fix must remove or correct the doubtful claim rather than replace it with another guess.
Nothing else in the file. Do not touch any other file.`

const translateRules = (
  lang: DescriptionLang,
) => `You translate the short descriptions of visual styles for GladOffice's style picker from English
into ${LANG_NAMES[lang]}. input.json holds, per style id, the English description ("en"), the
style's English name ("name") and its name in ${LANG_NAMES[lang]} ("localName", the name the
interface shows above the description).

Rules:
- Translate faithfully and naturally, as a careful museum label in ${LANG_NAMES[lang]} reads:
  same facts, nothing added or dropped, same 2 or 3 sentences. Keep it about as long as the
  English.
- When the description names the style, use localName (inflect it as the grammar needs).
  Established art-historical terms keep the form usual in ${LANG_NAMES[lang]}; names of crafts,
  places and peoples follow the usual spelling of ${LANG_NAMES[lang]}.
- Never translate "GladOffice". No quotation marks around the style name.
${lang === 'zh' ? '- Simplified Chinese: full-width punctuation, quotation marks “ ” and ‘ ’ only, no space between Chinese characters and Latin letters or digits. Use the glossary: 幻灯片 for presentation/slides, 网站 for website, 手机App for mobile app, 模板 for template, 社交媒体 for social media, 帖子 for social post, 视频 for video, 信息 for information.\n' : ''}${lang === 'ja' ? '- Japanese: です/ます is not needed; use the plain written style (である調 or noun-ending) consistently. Quotation marks 「」, no space between Japanese characters and Latin letters or digits.\n' : ''}${lang === 'fr' ? '- French: non-breaking spaces (U+00A0) before : ; ! ? and inside « ».\n' : ''}${lang === 'pt' ? '- Brazilian Portuguese spelling and vocabulary (not European Portuguese).\n' : ''}${lang === 'ko' ? '- Korean: plain written style (-다 endings) consistently.\n' : ''}
Write output.json: one JSON object, { "<style id>": "<translation>", ... }, every id of input.json
exactly once, nothing else. Do not touch any other file.`

function shard(stage: string, items: unknown[], size: number, rules: string) {
  const dir = work(stage)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  const names: string[] = []
  for (let i = 0; i * size < items.length; i++) {
    const nn = String(i).padStart(2, '0')
    const sdir = join(dir, nn)
    mkdirSync(sdir, { recursive: true })
    writeFileSync(
      join(sdir, 'input.json'),
      JSON.stringify(items.slice(i * size, (i + 1) * size), null, 1),
    )
    writeFileSync(join(sdir, 'RULES.md'), rules + '\n')
    writeFileSync(
      join(sdir, 'job.json'),
      JSON.stringify({
        model: MODEL,
        effort: EFFORT,
        cwd: sdir,
        prompt:
          'Read RULES.md and input.json in this folder and do exactly what RULES.md says. Write output.json in this folder.',
      }),
    )
    names.push(nn)
  }
  writeFileSync(join(dir, 'queue.txt'), names.join('\n') + '\n')
  console.log(`${stage}: ${names.length} shard(s), ${items.length} style(s) in ${dir}`)
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i < 0 ? undefined : process.argv[i + 1]
}

function prepare(stage: string) {
  const all = styles()
  const en = readDescriptions('en')
  const only = arg('ids')?.split(',')
  const pick = (s: Style) => (only ? only.includes(s.id) : true)
  if (stage === 'write' || stage === 'check') {
    const cats = categoryNames()
    const fragments = loadFragments(ROOT)
    const kw = readJson<{ styles: Record<string, string[]> }>('data/keywords/en.json').styles
    const stills = stillPrompts()
    const list = all.filter(pick).filter((s) => (stage === 'write' ? !en[s.id] : !!en[s.id]))
    const items = list.map((s) => ({
      ...styleFacts(s, cats, fragments, kw, stills),
      ...(stage === 'check' ? { description: en[s.id] } : {}),
    }))
    shard(stage, items, Number(arg('size') ?? 40), stage === 'write' ? WRITE_RULES : CHECK_RULES)
    return
  }
  const lang = arg('lang') as DescriptionLang
  if (!lang || lang === 'en' || !DESCRIPTION_LANGS.includes(lang))
    throw new Error('--lang <fr|zh|de|es|ja|ko|pt|it>')
  const have = readDescriptions(lang)
  const names = readJson<Record<string, string[]>>(`data/names/${lang}.json`)
  const items = all
    .filter(pick)
    .filter((s) => en[s.id] && !have[s.id])
    .map((s) => ({
      id: s.id,
      name: s.name.en,
      localName: names[s.id]?.[0] ?? s.name[lang] ?? s.name.en,
      en: en[s.id],
    }))
  shard(`translate-${lang}`, items, Number(arg('size') ?? 140), translateRules(lang))
}

function outputs(stage: string): { inputs: { id: string }[]; out: Record<string, unknown> }[] {
  const dir = work(stage)
  return readdirSync(dir)
    .filter((n) => /^\d+$/.test(n))
    .sort()
    .map((nn) => {
      const inputs = JSON.parse(readFileSync(join(dir, nn, 'input.json'), 'utf8')) as {
        id: string
      }[]
      const p = join(dir, nn, 'output.json')
      let out: Record<string, unknown> = {}
      if (existsSync(p)) {
        try {
          out = JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>
        } catch (e) {
          console.error(`${stage}/${nn}: output.json is not JSON (${(e as Error).message})`)
        }
      } else console.error(`${stage}/${nn}: no output.json`)
      return { inputs, out }
    })
}

function merge(stage: string) {
  const lang: DescriptionLang = stage.startsWith('translate-')
    ? (stage.slice(10) as DescriptionLang)
    : 'en'
  const all = readDescriptions(lang)
  const en = readDescriptions('en')
  let added = 0
  const problems: string[] = []
  const flagged: Record<string, { issue: string; doubt?: string }> = {}
  for (const { inputs, out } of outputs(stage))
    for (const { id } of inputs) {
      const v = out[id]
      if (stage === 'check') {
        const r = v as { ok?: boolean; issue?: string; fix?: string; doubt?: string } | undefined
        if (!r || typeof r.ok !== 'boolean') {
          problems.push(`${id}: no verdict`)
          continue
        }
        if (r.ok) continue
        if (typeof r.fix === 'string' && r.fix.trim()) {
          const errs = checkDescription('en', r.fix.trim())
          if (errs.length) {
            problems.push(`${id}: fix rejected (${errs.join('; ')})`)
            flagged[id] = { issue: r.issue ?? '', doubt: 'fix rejected' }
            continue
          }
          all[id] = r.fix.trim()
          added++
        }
        flagged[id] = { issue: r.issue ?? '', ...(r.doubt ? { doubt: r.doubt } : {}) }
        continue
      }
      if (typeof v !== 'string' || !v.trim()) {
        problems.push(`${id}: missing`)
        continue
      }
      const text = v.trim()
      const errs = checkDescription(lang, text, en[id])
      if (errs.length) {
        problems.push(`${id}: ${errs.join('; ')}`)
        continue
      }
      all[id] = text
      added++
    }
  writeDescriptions(lang, all)
  if (stage === 'check') {
    const p = join(ROOT, 'data/descriptions/check-report.json')
    const prev = existsSync(p)
      ? (JSON.parse(readFileSync(p, 'utf8')) as Record<string, unknown>)
      : {}
    writeFileSync(p, JSON.stringify({ ...prev, ...flagged }, null, 1) + '\n')
  }
  console.log(
    `${stage}: ${added} written to ${dataPath(lang)}${stage === 'check' ? `, ${Object.keys(flagged).length} flagged` : ''}`,
  )
  for (const p of problems) console.log(`  ! ${p}`)
}

function check(): number {
  const ids = styles().map((s) => s.id)
  const known = new Set(ids)
  const en = readDescriptions('en')
  let errors = 0
  for (const lang of DESCRIPTION_LANGS) {
    const d = readDescriptions(lang)
    const missing = ids.filter((id) => !d[id])
    const extra = Object.keys(d).filter((id) => !known.has(id))
    const bad = Object.entries(d).flatMap(([id, t]) =>
      checkDescription(lang, t, en[id]).map((e) => `${id}: ${e}`),
    )
    errors += extra.length + bad.length
    console.log(
      `${lang}: ${Object.keys(d).length}/${ids.length}${missing.length ? `, missing ${missing.length} (${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : ''})` : ''}${extra.length ? `, unknown ids ${extra.join(', ')}` : ''}`,
    )
    for (const b of bad) console.log(`  ! ${b}`)
  }
  return errors
}

const [cmd, stage] = process.argv.slice(2)
if (cmd === 'prepare' && stage) prepare(stage)
else if (cmd === 'merge' && stage) merge(stage)
else if (cmd === 'check') process.exit(check() ? 1 : 0)
else if (cmd === 'missing') check()
else {
  console.error('usage: prepare <write|check|translate> | merge <stage> | check | missing')
  process.exit(2)
}
