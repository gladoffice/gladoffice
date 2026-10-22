#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Converts Chinese templates to Simplified Chinese (template-semantics.md, Translations:
 * a Chinese template is written in Simplified Chinese; zh-TW is generated from it).
 *
 *   node tools/zh-simplify.mjs [ids…]     # the named templates, or every one that needs it
 *
 * A template written in Traditional Chinese gets its canvas texts, page names and notes
 * converted with OpenCC (Taiwan phrases `twp` → `cn`, then Hong Kong variants `hk` →
 * `cn`); every Chinese text set in a family without Simplified glyphs takes one from the
 * zh font table; a Traditional `i18n.zh` is converted the same way. Only the changed
 * values are rewritten, so the file keeps its layout.
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as OpenCC from 'opencc-js'
import { detectTemplateLanguage, templateText } from '../scripts/detect-lang.mjs'
import { TEMPLATES_ROOT, chineseConverters, readFamilies } from '../scripts/build-translations.mjs'
import {
  isSimplifiedChinese,
  isTraditionalChinese,
  mapFont,
} from '../scripts/translations-core.mjs'
import { setAt } from './lib/json-text-edit.mjs'

const HAN = /\p{Script=Han}/u
const fromTw = OpenCC.Converter({ from: 'twp', to: 'cn' })
const fromHk = OpenCC.Converter({ from: 'hk', to: 'cn' })
/** Traditional Chinese text in Simplified Chinese */
export const toSimplified = (text) => fromHk(fromTw(text))

/** Every text element with its JSON path */
function textPaths(template) {
  const out = []
  template.pages.forEach((page, p) => {
    const visit = (els, path) =>
      els.forEach((el, i) => {
        if (el.type === 'text') out.push({ el, path: [...path, i] })
        else if (el.type === 'group') visit(el.children, [...path, i, 'children'])
      })
    visit(page.elements, ['pages', p, 'elements'])
  })
  return out
}

/**
 * The edits that make one template keep the rule: `[{ path, value }]` (JSON paths),
 * empty when it already does.
 */
export async function simplifyEdits(template, families = readFamilies()) {
  const { cnToTw, twToCn } = await chineseConverters()
  const edits = []
  const zh = detectTemplateLanguage(template, families) === 'zh'
  const traditional = zh && !isSimplifiedChinese(templateText(template), cnToTw, twToCn)
  if (zh)
    for (const { el, path } of textPaths(template)) {
      const text = traditional ? toSimplified(el.text) : el.text
      if (text !== el.text) edits.push({ path: [...path, 'text'], value: text })
      if (HAN.test(text) && !families[el.fontFamily]?.subsets.includes('chinese-simplified'))
        edits.push({ path: [...path, 'fontFamily'], value: mapFont(el.fontFamily, 'zh', families) })
    }
  if (traditional)
    template.pages.forEach((page, p) => {
      for (const key of ['name', 'notes'])
        if (typeof page[key] === 'string' && toSimplified(page[key]) !== page[key])
          edits.push({ path: ['pages', p, key], value: toSimplified(page[key]) })
    })
  const i18n = template.i18n?.zh
  const zhText = [i18n?.name, i18n?.description, ...(i18n?.tags ?? [])].filter(Boolean).join('\n')
  if (i18n && (traditional || isTraditionalChinese(zhText, cnToTw, twToCn))) {
    for (const key of ['name', 'description'])
      if (typeof i18n[key] === 'string' && toSimplified(i18n[key]) !== i18n[key])
        edits.push({ path: ['i18n', 'zh', key], value: toSimplified(i18n[key]) })
    ;(i18n.tags ?? []).forEach((tag, i) => {
      if (toSimplified(tag) !== tag)
        edits.push({ path: ['i18n', 'zh', 'tags', i], value: toSimplified(tag) })
    })
  }
  return edits
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ids = process.argv.slice(2)
  const dir = join(TEMPLATES_ROOT, 'templates')
  const files = ids.length
    ? ids.map((id) => `${id}.json`)
    : readdirSync(dir).filter((f) => f.endsWith('.json'))
  const families = readFamilies()
  let changed = 0
  for (const file of files.sort()) {
    const path = join(dir, file)
    let text = readFileSync(path, 'utf8')
    const edits = await simplifyEdits(JSON.parse(text), families)
    if (!edits.length) continue
    for (const { path: at, value } of edits) text = setAt(text, at, value)
    writeFileSync(path, text)
    changed++
    console.log(`${file}: ${edits.length} change(s)`)
  }
  console.log(`✓ ${changed} template(s) converted`)
}
