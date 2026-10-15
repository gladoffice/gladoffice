#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Template text translations (docs/spec/template-semantics.md, Translations;
 * AUTHORING.md, Translating):
 *
 *   node tools/translations.mjs extract <ids…|--batch k/N> --lang en|fr|zh --out <dir> [--all]
 *   node tools/translations.mjs apply <dir>
 *   node tools/translations.mjs check <ids…|--batch k/N> --lang en|fr|zh|zh-TW
 *        [--fix-sizes] [--shots <dir>] [--scale 0.5] [--report <file>]
 *   node tools/translations.mjs status [--lang en|fr|zh]
 *
 * `--batch k/N` takes every N-th template of the sorted ids from the k-th on (k = 1…N),
 * so N translators can take one batch each. `check` runs one browser for all its ids;
 * run at most two at once.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cjkSpacing, zhQuotes } from '../../../tools/cjk-typography.mjs'
import { detectLanguage, templateText } from '../scripts/detect-lang.mjs'
import {
  TEMPLATES_ROOT,
  readFamilies,
  readTemplate,
  readTranslation,
  readerTranslation,
  translatedIds,
  translationPath,
} from '../scripts/build-translations.mjs'
import {
  MIN_SCALE,
  SHRINK_STEPS,
  TRANSLATED_LANGS,
  applyTranslation,
  fontsFor,
  hasLanguage,
  needsFont,
  placeholders,
  scaledSize,
  textElements,
} from '../scripts/translations-core.mjs'

const USAGE = `usage:
  translations.mjs extract <ids…|--batch k/N> --lang en|fr|zh --out <dir> [--all]
  translations.mjs apply <dir>
  translations.mjs check <ids…|--batch k/N> --lang en|fr|zh|zh-TW [--fix-sizes] [--shots <dir>] [--scale 0.5] [--report <file>]
  translations.mjs status [--lang en|fr|zh]`

function fail(message) {
  console.error(message)
  process.exit(2)
}

/** `argv` as { command, ids, flags }. */
export function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  const args = []
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (arg === '--all' || arg === '--fix-sizes') flags[arg.slice(2)] = true
    else if (arg.startsWith('--')) flags[arg.slice(2)] = rest[++i]
    else args.push(arg)
  }
  // a template may be named by its id or its file
  const ids = args.map((arg) =>
    arg
      .split('/')
      .pop()
      .replace(/\.json$/, ''),
  )
  return { command, args, ids, flags }
}

/** Every template id, sorted (the order batches are cut from). */
export function allIds(root = TEMPLATES_ROOT) {
  return readdirSync(join(root, 'templates'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort()
}

/** The k-th of N batches (k = 1…N): every N-th id from the k-th on. */
export function batchOf(ids, spec) {
  const m = /^(\d+)\/(\d+)$/.exec(String(spec))
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error(`--batch takes k/N with 1 ≤ k ≤ N: ${spec}`)
  const [k, n] = [+m[1], +m[2]]
  return [...ids].sort().filter((_, i) => i % n === k - 1)
}

/** The catalogue's detected language of each template (detected again when missing). */
function languages(root) {
  const index = join(root, 'src', 'index.json')
  const langs = new Map()
  if (existsSync(index))
    for (const meta of JSON.parse(readFileSync(index, 'utf8'))) langs.set(meta.id, meta.lang)
  return (template) => langs.get(template.id) ?? detectLanguage(templateText(template))
}

/** The language a translation is "into" when deciding whether a template is in it. */
const base = (lang) => (lang === 'zh-TW' ? 'zh' : lang)

/** One text to translate, with what a translator needs to keep it in its box. */
export function jobItem(key, el, targetLang) {
  const lineHeight = el.lineHeight || 1.2
  const lines = Math.max(
    String(el.text).split('\n').length,
    Math.round(el.height / (el.fontSize * lineHeight)),
    1,
  )
  // average advance of one character in em: full-width CJK, Latin (wider in capitals)
  const advance = base(targetLang) === 'zh' ? 1 : el.textTransform === 'uppercase' ? 0.68 : 0.55
  const perLine = el.width / (el.fontSize * advance * (1 + (el.letterSpacing || 0)))
  const item = { key, text: el.text }
  if (el.role) item.role = el.role
  return Object.assign(item, {
    boxWidth: Math.round(el.width),
    boxHeight: Math.round(el.height),
    fontSize: Math.round(el.fontSize * 10) / 10,
    lines: el.wrap === false ? String(el.text).split('\n').length : lines,
    maxChars: Math.max(1, Math.floor(perLine * (el.wrap === false ? 1 : lines))),
  })
}

/** The job for one template and language, or null when it has nothing to translate. */
export function makeJob(template, sourceLang, targetLang) {
  const items = textElements(template)
    .filter(({ el }) => hasLanguage(el.text))
    .map(({ key, el }) => jobItem(key, el, targetLang))
  if (!items.length) return null
  return {
    id: template.id,
    sourceLang,
    targetLang,
    name: template.name,
    category: template.category,
    items,
  }
}

export function extract({ ids, lang, out, all = false, root = TEMPLATES_ROOT }) {
  if (!TRANSLATED_LANGS.includes(lang))
    throw new Error(`--lang takes ${TRANSLATED_LANGS.join(', ')}`)
  if (!out) throw new Error('--out <dir> is required')
  mkdirSync(out, { recursive: true })
  const langOf = languages(root)
  const written = []
  for (const id of ids) {
    const template = readTemplate(id, root)
    const sourceLang = langOf(template)
    if (base(sourceLang) === lang) continue
    if (!all && existsSync(translationPath(lang, id, root))) continue
    const job = makeJob(template, sourceLang, lang)
    if (!job) continue
    writeFileSync(join(out, `${id}.${lang}.json`), JSON.stringify(job, null, 1) + '\n')
    written.push(job)
  }
  return written
}

const HAN = /\p{Script=Han}/u
const KANA_HANGUL = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
const LATIN = /\p{Script=Latin}/u
const GREEK_ONLY = /^[\p{Script=Greek}\P{L}]+$/u

const letters = (text) => text.toLowerCase().replace(/[^\p{L}]/gu, '')

/**
 * The text to store for a zh item: a name, address or handle kept in its own letters
 * keeps its original punctuation and spacing too (no Chinese commas or dropped spaces
 * inside Latin text); anything else is the translation as written.
 */
export function keptOriginal(item, lang) {
  const t = item.translation
  if (lang !== 'zh' || typeof t !== 'string' || HAN.test(t)) return t
  const own = letters(t)
  return own && own === letters(item.text) ? item.text : t
}

/** What is wrong with one translated item (empty when nothing). */
export function itemProblems(item, lang) {
  const out = []
  if (typeof item.translation !== 'string' || !item.translation.trim())
    return [`${item.key}: no translation`]
  const t = keptOriginal(item, lang)
  if (placeholders(t).join() !== placeholders(item.text).join())
    out.push(`${item.key}: placeholders differ from the source`)
  // a sentence left untranslated (a name or a short brand line may stay in Latin letters)
  const words = item.text.trim().split(/\s+/).length
  if (
    lang === 'zh' &&
    !item.confirmed &&
    !HAN.test(t) &&
    hasLanguage(item.text) &&
    words > 3 &&
    t !== item.text
  )
    out.push(`${item.key}: no Chinese in the zh translation`)
  // a handle, domain or e-mail address kept as it is
  const identifier = t === item.text && !/\s/.test(t) && /[.@]/.test(t)
  if (identifier) return out
  if (
    (lang === 'en' || lang === 'fr') &&
    (KANA_HANGUL.test(t) || (HAN.test(t) && !HAN.test(item.text)))
  )
    out.push(`${item.key}: CJK characters in the ${lang} translation`)
  if (lang === 'zh' && !item.confirmed && KANA_HANGUL.test(t))
    out.push(`${item.key}: Japanese kana or Korean hangul in the zh translation`)
  // a short Greek word or symbol (a classics class, an axis named λ) may stay
  const greek = GREEK_ONLY.test(t) && t.trim().split(/\s+/).length <= 3
  if ((lang === 'en' || lang === 'fr') && !LATIN.test(t) && /\p{L}/u.test(t) && !greek)
    out.push(`${item.key}: no Latin letters in the ${lang} translation`)
  return out
}

/**
 * A translation as it is stored: Chinese with no space between CJK and Latin or digits,
 * and “” ‘’ quotes (docs/spec/i18n.md, Chinese and Japanese typography).
 */
export function polish(text, lang) {
  return lang === 'zh' ? zhQuotes(cjkSpacing(text)) : text
}

/** A translation file from a translated job; `previous` keeps sizes of unchanged texts. */
export function translationFromJob(job, template, families, previous = null) {
  const keys = new Set(textElements(template).map(({ key }) => key))
  const problems = []
  const texts = {}
  for (const item of job.items) {
    if (!keys.has(item.key)) problems.push(`${item.key}: no such text in ${job.id}`)
    problems.push(...itemProblems(item, job.targetLang))
    const value =
      typeof item.translation === 'string'
        ? polish(keptOriginal(item, job.targetLang), job.targetLang)
        : null
    if (value !== null && value !== item.text) texts[item.key] = value
  }
  if (problems.length) return { problems }
  if (!Object.keys(texts).length) return { problems, translation: null }
  const fonts = fontsFor(template, texts, job.targetLang, families)
  // a text no hosted font draws in full (CJK mixed with Arabic, Thai…) shows the original
  const own = new Map(textElements(template).map(({ key, el }) => [key, el.fontFamily]))
  for (const [key, value] of Object.entries(texts))
    if (needsFont(fonts[key] ?? own.get(key), value, job.targetLang, families)) {
      delete texts[key]
      delete fonts[key]
    }
  if (!Object.keys(texts).length) return { problems, translation: null }
  const translation = { texts }
  if (Object.keys(fonts).length) translation.fonts = fonts
  const sizes = {}
  for (const [key, size] of Object.entries(previous?.sizes ?? {}))
    if (previous.texts?.[key] === texts[key]) sizes[key] = size
  if (Object.keys(sizes).length) translation.sizes = sizes
  return { problems, translation }
}

export function writeTranslation(lang, id, translation, root = TEMPLATES_ROOT) {
  const path = translationPath(lang, id, root)
  mkdirSync(resolve(path, '..'), { recursive: true })
  writeFileSync(path, JSON.stringify(translation, null, 2) + '\n')
}

/** zh-TW's own sizes: those of `sizes` that differ from the inherited zh ones. */
export function ownSizes(sizes, inherited = {}) {
  return Object.fromEntries(Object.entries(sizes).filter(([key, size]) => size !== inherited[key]))
}

/**
 * Keeps zh-TW's own sizes only for texts whose zh text did not change (`previous` and
 * `current` are the zh translation before and after); the file goes when none is left.
 */
function pruneZhTwSizes(id, previous, current, root) {
  const path = translationPath('zh-TW', id, root)
  if (!existsSync(path)) return
  const sizes = {}
  for (const [key, size] of Object.entries(JSON.parse(readFileSync(path, 'utf8')).sizes ?? {}))
    if (previous?.texts?.[key] === current.texts[key]) sizes[key] = size
  if (Object.keys(sizes).length) writeTranslation('zh-TW', id, { sizes }, root)
  else rmSync(path)
}

export function apply({ dir, root = TEMPLATES_ROOT }) {
  const families = readFamilies()
  const results = []
  for (const name of readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()) {
    let job
    try {
      job = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    } catch (err) {
      results.push({ file: name, problems: [`not JSON: ${err.message}`] })
      continue
    }
    if (!job?.id || !TRANSLATED_LANGS.includes(job.targetLang) || !Array.isArray(job.items)) {
      results.push({ file: name, problems: ['not a translation job'] })
      continue
    }
    if (!existsSync(join(root, 'templates', `${job.id}.json`))) {
      results.push({ file: name, problems: [`no template ${job.id}`] })
      continue
    }
    const template = readTemplate(job.id, root)
    const previous = readTranslation(job.targetLang, job.id, root)
    const { problems, translation } = translationFromJob(job, template, families, previous)
    if (!problems.length && translation) {
      writeTranslation(job.targetLang, job.id, translation, root)
      if (job.targetLang === 'zh') pruneZhTwSizes(job.id, previous, translation, root)
    }
    results.push({
      file: name,
      id: job.id,
      lang: job.targetLang,
      problems,
      written: !!translation && !problems.length,
    })
  }
  return results
}

// ── check: render translated pages and measure every translated text ─────────────

/** Measures the text elements `ids` of the rendered page (run in the page). */
function measureInPage(ids) {
  const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const out = {}
  for (const node of document.querySelectorAll('[data-el-type="text"]')) {
    const id = node.dataset.elId
    if (!ids.includes(id)) continue
    const inner = node.firstElementChild
    if (!inner) continue
    const cs = getComputedStyle(inner)
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing
    // a word breaks only at spaces; CJK between any two characters
    const words = inner.innerText
      .split(/\s+/)
      .flatMap((w) => (CJK.test(w) ? [...w] : [w]))
      .filter(Boolean)
    const padding = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight)
    const widest = Math.max(0, ...words.map((w) => ctx.measureText(w).width))
    out[id] = {
      boxW: node.clientWidth - padding,
      boxH: node.clientHeight,
      contentH: inner.scrollHeight,
      widest: Math.round(widest * 10) / 10,
      nowrap: cs.whiteSpace === 'pre',
      lineW: cs.whiteSpace === 'pre' ? inner.scrollWidth : 0,
    }
  }
  return out
}

async function renderAndMeasure(page, template, index, elementIds) {
  await page.setViewportSize({
    width: template.width,
    height: template.pages[index].height ?? template.height,
  })
  await page.evaluate(([tpl, idx]) => window.__renderPage(tpl, idx), [template, index])
  return page.evaluate(measureInPage, elementIds)
}

/** Why a measured text overflows (null when it fits); `original` is the source's measure. */
export function overflowOf(m, original, fontSize) {
  if (!m) return null
  if (m.nowrap && m.lineW > m.boxW + 1)
    return `line ${Math.round(m.lineW)}px wider than box ${Math.round(m.boxW)}px`
  if (m.widest > m.boxW + 1)
    return `word ${Math.round(m.widest)}px wider than box ${Math.round(m.boxW)}px`
  const slack = Math.max(2, fontSize * 0.15)
  const room = Math.max(m.boxH, original?.contentH ?? 0)
  if (m.contentH > room + slack)
    return `text ${Math.round(m.contentH)}px taller than ${original && original.contentH > m.boxH ? 'the original text' : 'its box'} ${Math.round(room)}px`
  return null
}

/**
 * Renders each translated page of `template` in `lang` and measures every translated
 * text; with `fixSizes`, steps overflowing texts down (PowerPoint's steps, ≥ 70%).
 * Returns { translation, items: [{ key, problem, size? }] } (problems that remain).
 */
/**
 * The next size down from `current` for text sized `own`: the first shrink step whose
 * half-point size is smaller (rounding can keep a small size where it was), none
 * below 70%.
 */
export function smallerSize(own, current) {
  return SHRINK_STEPS.filter((s) => s >= MIN_SCALE)
    .map((s) => scaledSize(own, s))
    .find((size) => size < current)
}

/** Every key a translation changes: its text, family or size. */
const changedKeys = (translation) => [
  ...new Set(['texts', 'fonts', 'sizes'].flatMap((field) => Object.keys(translation[field] ?? {}))),
]

async function checkTemplate(page, template, translation, lang, { fixSizes, shots, inline }) {
  const sizes = { ...(translation.sizes ?? {}) }
  const byKey = new Map(textElements(template).map((t) => [t.key, t]))
  const remaining = []
  const fixed = []
  for (let index = 0; index < template.pages.length; index++) {
    const pageId = template.pages[index].id
    const keys = changedKeys(translation).filter((k) => byKey.get(k)?.page.id === pageId)
    if (!keys.length) continue
    const elementIds = keys.map((k) => byKey.get(k).el.id)
    const keyOf = new Map(keys.map((k) => [byKey.get(k).el.id, k]))
    let original = null
    const render = async () =>
      renderAndMeasure(
        page,
        inline(applyTranslation(template, { ...translation, sizes }, lang)),
        index,
        elementIds,
      )
    let measured = await render()
    const problems = async () => {
      const out = new Map()
      for (const [id, m] of Object.entries(measured)) {
        const key = keyOf.get(id)
        const size = sizes[key] ?? byKey.get(key).el.fontSize
        let problem = overflowOf(m, null, size)
        if (problem && problem.startsWith('text')) {
          // an auto-height box may already have grown in the source: compare with it
          original ??= await renderAndMeasure(page, inline(template), index, elementIds)
          problem = overflowOf(m, original[id], size)
        }
        if (problem) out.set(key, problem)
      }
      return out
    }
    let over = await problems()
    while (fixSizes && over.size) {
      let stepped = false
      for (const key of over.keys()) {
        const own = byKey.get(key).el.fontSize
        const next = smallerSize(own, sizes[key] ?? own)
        if (next === undefined) continue
        sizes[key] = next
        stepped = true
      }
      if (!stepped) break
      measured = await render()
      over = await problems()
    }
    for (const [key, problem] of over)
      remaining.push({ key, problem, text: translation.texts[key] ?? byKey.get(key).el.text })
    if (shots) {
      await renderAndMeasure(
        page,
        inline(applyTranslation(template, { ...translation, sizes }, lang)),
        index,
        [],
      )
      await page.locator('#artboard-page').screenshot({
        path: join(shots, `${template.id}.${lang}.p${index + 1}.png`),
        scale: 'device',
      })
    }
  }
  for (const [key, size] of Object.entries(sizes))
    if (size !== translation.sizes?.[key]) fixed.push({ key, size })
  const out = { ...translation }
  if (Object.keys(sizes).length) out.sizes = sizes
  return { translation: out, remaining, fixed }
}

export async function check({
  ids,
  lang,
  fixSizes = false,
  shots,
  scale = 1,
  root = TEMPLATES_ROOT,
}) {
  if (![...TRANSLATED_LANGS, 'zh-TW'].includes(lang))
    throw new Error('--lang takes en, fr, zh or zh-TW')
  const { inlineAssetsForRender, withRenderPage } = await import('./lib/browser.mjs')
  const families = readFamilies()
  const results = []
  if (shots) mkdirSync(shots, { recursive: true })
  // pictures matter only for the screenshots; measuring text needs none
  const inline = shots
    ? inlineAssetsForRender
    : (t) => {
        const copy = JSON.parse(JSON.stringify(t))
        const strip = (els) => {
          for (const el of els) {
            if (el.type === 'image') el.src = ''
            else if (el.type === 'group') strip(el.children)
          }
        }
        for (const p of copy.pages) strip(p.elements)
        return copy
      }
  await withRenderPage(
    async (page) => {
      for (const id of ids) {
        const template = readTemplate(id, root)
        const translation = await readerTranslation(template, lang, root, families)
        if (!translation) continue
        const started = Date.now()
        const result = await checkTemplate(page, template, translation, lang, {
          fixSizes,
          shots,
          inline,
        })
        if (fixSizes && result.fixed.length)
          writeTranslation(
            lang,
            id,
            // zh-TW is generated: only its own sizes are stored
            lang === 'zh-TW'
              ? {
                  sizes: ownSizes(result.translation.sizes, readTranslation('zh', id, root)?.sizes),
                }
              : result.translation,
            root,
          )
        results.push({
          id,
          lang,
          texts: changedKeys(translation).length,
          ...result,
          translation: undefined,
        })
        const tag = result.remaining.length ? `⚠ ${result.remaining.length} overflow` : '✓'
        const fix = result.fixed.length ? `, ${result.fixed.length} size(s) set` : ''
        const seconds = ((Date.now() - started) / 1000).toFixed(1)
        console.log(
          `${tag}  ${id} (${lang}, ${changedKeys(translation).length} texts${fix}, ${seconds} s)`,
        )
        for (const r of result.remaining)
          console.log(`     ${r.key}: ${r.problem} — ${JSON.stringify(r.text).slice(0, 80)}`)
      }
    },
    { deviceScaleFactor: scale },
  )
  return results
}

/** Templates with a translation to check in `lang` (zh-TW: generated ones too). */
function checkable(lang, root) {
  if (lang !== 'zh-TW') return translatedIds(lang, root)
  const index = JSON.parse(readFileSync(join(root, 'src', 'index.json'), 'utf8'))
  return index
    .filter((m) => m.tr?.includes('zh-TW'))
    .map((m) => m.id)
    .sort()
}

async function main() {
  const { command, args, ids, flags } = parseArgs(process.argv.slice(2))
  const root = TEMPLATES_ROOT
  const select = (pool) => {
    if (flags.batch) return batchOf(ids.length ? ids : pool, flags.batch)
    if (!ids.length) fail(`${command}: name template ids or --batch k/N\n${USAGE}`)
    return ids
  }
  if (command === 'extract') {
    const jobs = extract({
      ids: select(allIds(root)),
      lang: flags.lang,
      out: flags.out,
      all: flags.all,
    })
    const items = jobs.reduce((n, j) => n + j.items.length, 0)
    const chars = jobs.reduce((n, j) => n + j.items.reduce((m, i) => m + i.text.length, 0), 0)
    console.log(`✓ ${jobs.length} job(s), ${items} text(s), ${chars} characters → ${flags.out}`)
  } else if (command === 'apply') {
    if (!args[0]) fail(USAGE)
    const results = apply({ dir: resolve(args[0]) })
    let bad = 0
    for (const r of results) {
      if (r.problems.length) {
        bad++
        console.log(`✗ ${r.file}\n${r.problems.map((p) => `     ${p}`).join('\n')}`)
      } else
        console.log(
          `${r.written ? '✓' : '·'} ${r.file}${r.written ? '' : ' (nothing to translate)'}`,
        )
    }
    console.log(`${results.length - bad} applied, ${bad} with problems`)
    if (bad) process.exitCode = 1
  } else if (command === 'check') {
    const lang = flags.lang
    const results = await check({
      ids: select(checkable(lang, root)),
      lang,
      fixSizes: !!flags['fix-sizes'],
      shots: flags.shots && resolve(flags.shots),
      scale: Number(flags.scale ?? (flags.shots ? 0.5 : 1)),
    })
    if (flags.report) writeFileSync(flags.report, JSON.stringify(results, null, 2))
    const over = results.reduce((n, r) => n + r.remaining.length, 0)
    const fixed = results.reduce((n, r) => n + r.fixed.length, 0)
    console.log(
      `${results.length} template(s): ${fixed} size(s) set, ${over} text(s) still overflow`,
    )
    if (over) process.exitCode = 1
  } else if (command === 'status') {
    const langOf = languages(root)
    const ids = allIds(root)
    const templates = ids.map((id) => readTemplate(id, root))
    for (const lang of flags.lang ? [flags.lang] : TRANSLATED_LANGS) {
      const done = new Set(translatedIds(lang, root))
      const needed = templates.filter((t) => base(langOf(t)) !== lang && makeJob(t, '', lang))
      const missing = needed.filter((t) => !done.has(t.id)).length
      console.log(`${lang}: ${done.size} translated, ${missing} to translate (of ${needed.length})`)
    }
  } else fail(USAGE)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
