#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * The "Made with GladOffice" credit in website footers (docs/spec/template-semantics.md,
 * Footer credit): an ordinary text linking to https://gladoffice.com/, the last child of
 * every page's footer band, set like the footer's own small print.
 *
 *   node tools/footer-credit.mjs insert [ids…] [--write]     # add it where it is missing
 *   node tools/footer-credit.mjs fill <phrases.json> [--write] # the delivered phrase everywhere
 *
 * `insert` handles footer bands that stack their content in a column and hug it (or have
 * room left under it); it lists every other page for placement by hand. Run
 * `tools/settle-geometry.mjs --write` on the templates it wrote. `fill` takes
 * `{ "<lang>": "<phrase>" }`: it writes the phrase of the template's own language into the
 * template (English where there is none) and the phrase of each translation's language into
 * that translation, with its source hash and a font where the credit's own cannot draw it.
 * Without --write both only report.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { detectTemplateLanguage } from '../scripts/detect-lang.mjs'
import {
  TEMPLATES_ROOT,
  readFamilies,
  readTranslation,
  translationPath,
} from '../scripts/build-translations.mjs'
import { CREDIT_URL, isFooterCredit } from '../scripts/footer-credit-core.mjs'
import { TRANSLATED_LANGS, mapFont, needsFont } from '../scripts/translations-core.mjs'
import { sourceHash } from '../scripts/translation-sources.mjs'
import { appendTo, setScalarsAt } from './lib/json-text-edit.mjs'

export const CREDIT_ID = 'footer-credit'
export const CREDIT_TEXT = 'Made with GladOffice'
/** where the phrase does not fit a narrow footer */
export const CREDIT_SHORT = 'GladOffice'
/** space above the credit in the footer's column */
const SPACE = 16
/** the roles of a footer's small print, the credit's model first */
const SMALL_PRINT = ['legal', 'footer', 'contact', 'caption', 'nav', 'label']

const texts = (els, out = []) => {
  for (const el of els ?? []) {
    if (el.type === 'text') out.push(el)
    else if (el.type === 'group') texts(el.children, out)
  }
  return out
}

/**
 * every page's footer band: the last group of kind `footer`, a top-level band or one inside a
 * band (the export makes either the page's footer), with its path from `page.elements`
 */
export function footerBands(template) {
  return template.pages.map((page, pageIndex) => {
    let found = { path: /** @type {number[]} */ ([]), band: undefined }
    const visit = (els, at) =>
      els.forEach((el, i) => {
        if (el.type !== 'group') return
        if (el.section === 'footer') found = { path: [...at, i], band: el }
        else visit(el.children, [...at, i])
      })
    const top = page.elements.findLastIndex((el) => el.section === 'footer')
    if (top >= 0) found = { path: [top], band: page.elements[top] }
    else visit(page.elements, [])
    return { page, pageIndex, ...found }
  })
}

/** the credits a band holds */
export const creditsIn = (band) => texts(band?.children).filter(isFooterCredit)

/** the footer's small print the credit is set like: its copyright line, else its smallest text */
export function smallPrint(band) {
  const all = texts(band.children).filter((el) => !isFooterCredit(el) && String(el.text).trim())
  if (!all.length) return null
  const rank = (el) => {
    const r = SMALL_PRINT.indexOf(el.role)
    return r < 0 ? SMALL_PRINT.length : r
  }
  const legal = all.filter((el) => el.role === 'legal')
  const pool = legal.length ? legal : all
  return pool.reduce((best, el) =>
    el.fontSize < best.fontSize || (el.fontSize === best.fontSize && rank(el) < rank(best))
      ? el
      : best,
  )
}

const r2 = (n) => Math.round(n * 100) / 100

/** where `el` starts and ends across `group` (children's boxes are their parent's), or null */
function spanIn(group, el) {
  for (const child of group.children ?? []) {
    if (child === el) return [child.x, child.x + child.width]
    const inner = spanIn(child, el)
    if (inner) return [child.x + inner[0], child.x + inner[1]]
  }
  return null
}

/**
 * The credit for a band that stacks its content in a column, or why it needs a hand: its
 * box is where the column puts it (settle-geometry measures it exactly).
 */
export function creditFor(band, families, model = band && smallPrint(band)) {
  if (band?.type !== 'group') return { reason: 'no footer band' }
  const al = band.autoLayout
  if (al?.direction !== 'column')
    return { reason: al ? `${al.direction} layout` : 'no auto layout' }
  if (!model) return { reason: 'no text in the footer' }
  const pad = { t: 0, r: 0, b: 0, l: 0, ...al.padding }
  const flow = band.children.filter((el) => !el.layout?.absolute)
  if (!flow.length) return { reason: 'only absolute content' }
  // never flush with the band's bottom edge
  const below = Math.max(0, SPACE - 4 - pad.b)
  const bottom = Math.max(
    pad.t,
    ...flow.map((el) => el.y + el.height + (el.layout?.margin?.b ?? 0)),
  )
  const gap = flow.length ? (al.gap ?? 0) : 0
  const margin = Math.max(0, SPACE - gap)
  const lineHeight = model.lineHeight ?? 1.2
  const height = r2(model.fontSize * lineHeight)
  const y = r2(bottom + gap + margin)
  // a fixed band keeps its height: the column, credit included, must fit inside it
  const top = Math.min(...flow.map((el) => el.y), bottom)
  const atTop = !al.justify || al.justify === 'start'
  const needed = (atTop ? y + height : pad.t + bottom - top + gap + margin + height) + below + pad.b
  if (band.layout?.height === 'fixed' && needed > band.height)
    return { reason: 'fixed height, no room' }
  const family = families[model.fontFamily]?.subsets.includes('latin')
    ? model.fontFamily
    : mapFont(model.fontFamily, 'en', families)
  const align = model.align === 'justify' ? 'left' : (model.align ?? 'left')
  // the small print's own margin, where the column's content sets it rather than the column
  const span = spanIn(band, model)
  const inset = (n) => (n > 1 && n < band.width / 4 ? r2(n) : 0)
  const l = span && align !== 'right' ? inset(span[0] - pad.l) : 0
  const r = span && align !== 'left' ? inset(band.width - pad.r - span[1]) : 0
  /** @type {Record<string, unknown>} */
  const credit = {
    id: CREDIT_ID,
    role: 'footer',
    type: 'text',
    x: pad.l + l,
    y,
    width: r2(band.width - pad.l - pad.r - l - r),
    height,
    rotation: 0,
    opacity: 1,
    text: CREDIT_TEXT,
    fontFamily: family,
    fontSize: model.fontSize,
    fontWeight: model.fontWeight ?? 400,
    italic: !!model.italic,
    underline: false,
    strike: false,
    align,
    lineHeight,
    letterSpacing: model.letterSpacing ?? 0,
    color: model.color,
  }
  if (model.textTransform) credit.textTransform = model.textTransform
  if (model.dir) credit.dir = model.dir
  Object.assign(credit, {
    autoHeight: true,
    link: { url: CREDIT_URL },
    animations: [
      { effect: 'hover-underline', duration: 160, delay: 0, trigger: 'hover', order: 0 },
    ],
    layout: { width: 'fill', height: 'hug', margin: { t: margin, r, b: below, l } },
  })
  const phone = model.responsive?.phone?.fontSize
  const tablet = model.responsive?.tablet?.fontSize
  if (phone || tablet)
    credit.responsive = {
      ...(tablet && { tablet: { fontSize: tablet } }),
      ...(phone && { phone: { fontSize: phone } }),
    }
  return { credit }
}

/**
 * the column that takes the credit: the band, or the full-width column wrapping its content
 * when the band itself has no side padding (the wrapper holds the margins and the ground)
 */
export function columnOf(band) {
  let column = band
  const path = /** @type {number[]} */ ([])
  for (;;) {
    const pad = { l: 0, r: 0, ...column.autoLayout?.padding }
    const flow = column.children.filter((el) => !el.layout?.absolute)
    const last = flow.at(-1)
    if (pad.l || pad.r || last?.type !== 'group') break
    if (last.autoLayout?.direction !== 'column' || last.width < column.width * 0.8) break
    path.push(column.children.indexOf(last))
    column = last
  }
  return { column, path }
}

/** the template text with a credit in every footer that has none, and the pages left alone */
export function insertCredits(text, families) {
  const template = JSON.parse(text)
  const left = []
  let inserted = 0
  for (const { page, pageIndex, path, band } of footerBands(template)) {
    if (creditsIn(band).length) continue
    const { column, path: inner } = band ? columnOf(band) : { column: band, path: [] }
    const { credit, reason } = creditFor(column, families, band && smallPrint(band))
    if (!credit) {
      left.push({ page: page.id, reason })
      continue
    }
    const ids = new Set()
    const collect = (els) => els.forEach((el) => (ids.add(el.id), collect(el.children ?? [])))
    collect(page.elements)
    for (let n = 2; ids.has(credit.id); n++) credit.id = `${CREDIT_ID}-${n}`
    const at = [...path, ...inner].flatMap((i, n) => (n ? ['children', i] : [i]))
    text = appendTo(text, ['pages', pageIndex, 'elements', ...at, 'children'], [credit])
    inserted++
  }
  return { text, inserted, left }
}

const base = (lang) => (lang === 'zh-TW' ? 'zh' : lang)

/**
 * The delivered phrases filled in: the template's own credits in its language, each
 * translation's in its own. Short credits (`GladOffice`) stay as they are.
 */
export function fillCredits(id, phrases, families, root = TEMPLATES_ROOT) {
  const path = join(root, 'templates', `${id}.json`)
  let text = readFileSync(path, 'utf8')
  const template = JSON.parse(text)
  const own = base(detectTemplateLanguage(template, families))
  const phrase = phrases[own] ?? phrases.en ?? CREDIT_TEXT
  const credits = []
  const edits = []
  template.pages.forEach((page, p) => {
    const visit = (els, at) =>
      els.forEach((el, i) => {
        const here = [...at, i]
        if (isFooterCredit(el) && el.text !== CREDIT_SHORT) {
          credits.push({ key: `${page.id}/${el.id}`, el })
          if (el.text !== phrase) edits.push({ path: [...here, 'text'], value: phrase })
          // the family taken from the footer drew English; the phrase may need another
          if (TRANSLATED_LANGS.includes(own) && needsFont(el.fontFamily, phrase, own, families)) {
            el.fontFamily = mapFont(el.fontFamily, own, families)
            edits.push({ path: [...here, 'fontFamily'], value: el.fontFamily })
          }
        } else if (el.type === 'group') visit(el.children, [...here, 'children'])
      })
    visit(page.elements, ['pages', p, 'elements'])
  })
  if (edits.length) text = setScalarsAt(text, edits)
  const translations =
    /** @type {Record<string, { texts: Record<string, string>; source: Record<string, string> }>} */ ({})
  for (const lang of TRANSLATED_LANGS) {
    if (lang === own || !phrases[lang] || !existsSync(translationPath(lang, id, root))) continue
    const { source = {}, ...rest } = readTranslation(lang, id, root) ?? { texts: {} }
    rest.texts ??= {}
    const fonts = { ...rest.fonts }
    for (const { key, el } of credits) {
      rest.texts[key] = phrases[lang]
      source[key] = sourceHash(phrase)
      if (needsFont(el.fontFamily, phrases[lang], lang, families))
        fonts[key] = mapFont(el.fontFamily, lang, families)
      else delete fonts[key]
    }
    if (Object.keys(fonts).length) rest.fonts = fonts
    else delete rest.fonts
    translations[lang] = { ...rest, source }
  }
  return { text, changed: edits.length, credits: credits.length, translations }
}

const websiteIds = (root) =>
  readdirSync(join(root, 'templates'))
    .filter((f) => f.startsWith('website-') && f.endsWith('.json'))
    .map((f) => f.slice(0, -'.json'.length))
    .sort()

function main(argv) {
  const write = argv.includes('--write')
  const [command, ...rest] = argv.filter((a) => a !== '--write')
  const families = readFamilies()
  if (command === 'insert') {
    let inserted = 0
    let templates = 0
    for (const id of rest.length ? rest : websiteIds(TEMPLATES_ROOT)) {
      const path = join(TEMPLATES_ROOT, 'templates', `${id}.json`)
      const before = readFileSync(path, 'utf8')
      if (JSON.parse(before).category !== 'website') continue
      const out = insertCredits(before, families)
      for (const { page, reason } of out.left) console.log(`${id}\t${page}\t${reason}`)
      if (!out.inserted) continue
      inserted += out.inserted
      templates++
      if (write) writeFileSync(path, out.text)
    }
    console.error(`${inserted} credit(s) in ${templates} template(s)${write ? '' : ' (dry run)'}`)
  } else if (command === 'fill' && rest[0]) {
    const phrases = JSON.parse(readFileSync(rest[0], 'utf8'))
    let credits = 0
    for (const id of websiteIds(TEMPLATES_ROOT)) {
      const out = fillCredits(id, phrases, families)
      if (!out.credits) continue
      credits += out.credits
      if (!write) continue
      if (out.changed) writeFileSync(join(TEMPLATES_ROOT, 'templates', `${id}.json`), out.text)
      for (const [lang, tr] of Object.entries(out.translations))
        writeFileSync(translationPath(lang, id), JSON.stringify(tr, null, 2) + '\n')
    }
    console.error(`${credits} credit(s) filled${write ? '' : ' (dry run)'}`)
  } else {
    console.error(
      'usage: footer-credit.mjs insert [ids…] [--write] | fill <phrases.json> [--write]',
    )
    process.exit(2)
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))
