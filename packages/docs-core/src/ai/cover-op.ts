// SPDX-License-Identifier: Apache-2.0
// setCoverPage (docs/spec/docs-shared-agent.md, Editor commands as tools): Insert › Cover Page
// and Remove Current Cover Page, through the gallery's own blocks (editor/cover-pages.ts).
// Loaded on use with the other more-ops (more-op-catalog.ts): the gallery stays out of first open.
import type { MoreOpRun } from './more-op-catalog'
import { validateShape } from './ops/validate'
import {
  COVER_PRESETS,
  coverPageRange,
  setCoverPageTr,
  type CoverPreset,
} from '../editor/cover-pages'
import { t } from '../i18n/locale'

/**
 * The op's text fields and the gallery placeholders they replace. The subtitle comes before
 * the title, whose placeholder a language may spell inside the subtitle's; a line holds one
 * of the two, and the author can share a line with the date.
 */
const TEXT_FIELDS = {
  subtitle: 'editorCoverSubtitle',
  title: 'editorCoverTitle',
  author: 'editorCoverAuthor',
} as const

const presetIds = () => COVER_PRESETS.map((preset) => preset.id)

/** placeholders are found in the preset's own line, so given text is never searched again */
function fillLine(line: string, op: Record<string, unknown>): string {
  const edits: Array<[at: number, length: number, value: string]> = []
  let headline = false
  for (const [field, key] of Object.entries(TEXT_FIELDS)) {
    const placeholder = t(key)
    const at = line.indexOf(placeholder)
    if (at < 0 || (headline && field !== 'author')) continue
    if (field !== 'author') headline = true
    if (typeof op[field] === 'string') edits.push([at, placeholder.length, op[field].trim()])
  }
  return edits
    .sort((a, b) => b[0] - a[0])
    .reduce(
      (text, [at, length, value]) => text.slice(0, at) + value + text.slice(at + length),
      line,
    )
}

function withTexts(preset: CoverPreset, op: Record<string, unknown>): CoverPreset {
  return {
    id: preset.id,
    name: preset.name,
    paras: preset.paras.map((para) =>
      para.text ? { ...para, text: fillLine(para.text, op) } : para,
    ),
  }
}

export const COVER_PAGE_SIGNATURE = `{ op: "setCoverPage", preset: "${presetIds().join('"|"')}"|null, title?, subtitle?, author?: text }  // Insert › Cover Page: the gallery cover at the start of the document, then a page break; it replaces an earlier gallery cover; title, subtitle and author replace its placeholder text where the preset has that line (the date is today's); preset null = Remove Current Cover Page`

export const COVER_PAGE_RUN: MoreOpRun = {
  validate(op, where) {
    const shape = validateShape(op, this, where)
    if (shape) return shape
    if (op.preset !== null && !presetIds().includes(op.preset as string))
      return `${where}: preset must be one of ${presetIds().join(', ')}, or null to remove the cover`
    for (const field of Object.keys(TEXT_FIELDS)) {
      const value = op[field]
      if (value === undefined) continue
      if (typeof value !== 'string' || !value.trim()) return `${where}: ${field} must be text`
      if (op.preset === null) return `${where}: ${field} needs a preset`
    }
    return null
  },
  apply(op, env) {
    const found = COVER_PRESETS.find((preset) => preset.id === op.preset)
    const before = env.tr.doc.childCount
    if (!setCoverPageTr(env.tr, found ? withTexts(found, op) : null))
      throw new Error('setCoverPage: the document has no gallery cover page to remove')
    const cover = coverPageRange(env.tr.doc)
    let blocks = 0
    env.tr.doc.forEach((node, pos) => {
      if (cover && pos >= cover.from && pos < cover.to) blocks++
    })
    const moved = env.tr.doc.childCount - before
    const shift = `the blocks after it moved by ${moved > 0 ? '+' : ''}${moved}`
    const report = found
      ? `the "${found.id}" cover is blocks 0-${blocks - 1} (${blocks - 1} cover paragraphs, then a page break); ${shift}`
      : `removed the cover page; ${shift}`
    return { op: op.op, matched: 1, changed: 1, skippedProtected: 0, report }
  },
}
