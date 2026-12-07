// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmDocNode } from '@tiptap/pm/model'
import { generateTocFieldXml, type TocEntry } from '@gladoffice/docx-engine'
import { isEastAsianFontName } from '../../font-list'
import { t } from '../../i18n/locale'
import { isTrackedDeleted } from '../doc-utils'
import { headingStyleIdFor } from '../heading-style'
import { linkRangeAt, safeLinkHref } from '../../editor/link-actions'
import { rewriteCase, type CaseMode } from '../../editor/case-transform'
import { dirFlipAttrs, effectiveBidi } from '../../editor/direction'
import type { Op, OpResult, SelRange, RunEnv } from '../ops'
import { parseTwips } from '../lengths'
import { compileFind, expandReplacement, findInTextblock } from '../../editor/find'
import {
  PARA_KEYS,
  PARA_LENGTH_KEYS,
  PICTURE_WRAPS,
  present,
  normalizeHex,
  usesFindEngine,
  findOptions,
} from './validate'
import {
  wantsAiMark,
  topLevelBlocks,
  blockText,
  matchTarget,
  scopedRange,
  paragraphsIn,
  insideClip,
  targetOf,
  BOOL_MARK_TYPES,
  changedAttrs,
  markChanged,
} from './targets'

/**
 * Patch paragraph attrs on every paragraph the matched blocks contain. The one
 * implementation behind the model's setParagraphFormat and the ribbon's
 * setParagraphAttrs; `imageAlign` (UI alignment) also lands on matched image
 * blocks as their w:jc. An explicit spacing value turns Word's "Auto" spacing off.
 * `direction` flips each paragraph as the ribbon's direction buttons do, before the patch.
 */
function applyParagraphPatch(
  env: RunEnv,
  op: Op,
  patch: Record<string, unknown>,
  imageAlign?: unknown,
  direction?: 'ltr' | 'rtl',
): OpResult {
  const { tr, ctx, sel } = env
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  if ('spaceBefore' in patch && !('spaceBeforeAuto' in patch)) patch.spaceBeforeAuto = false
  if ('spaceAfter' in patch && !('spaceAfterAuto' in patch)) patch.spaceAfterAuto = false
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      if (imageAlign !== undefined && b.node.attrs.blockType === 'image') {
        const align = imageAlign ?? null
        if (b.node.attrs.imageAlign !== align) {
          tr.setNodeMarkup(b.pos, undefined, { ...b.node.attrs, imageAlign: align })
          changed++
        }
      } else {
        skippedProtected++
      }
      continue
    }
    for (const p of paragraphsIn(b, scoped)) {
      const bidi = direction === 'rtl'
      const flip =
        direction !== undefined &&
        p.node.attrs.bidi !== undefined &&
        effectiveBidi(p.node.attrs) !== bidi
      const attrs = { ...(flip ? dirFlipAttrs(p.node.attrs, bidi) : p.node.attrs), ...patch }
      const dirty = Object.keys(attrs).some((k) => attrs[k] !== p.node.attrs[k])
      if (!dirty) continue
      tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, attrs))
      changed++
    }
  }
  return { op: op.op, matched: matched.length, changed, skippedProtected }
}

/** patch applied onto each text node's existing docTextStyle attrs (fonts route to their rFonts slot) */
function buildTextMarkPatch(op: Op): Record<string, unknown> {
  const patch: Record<string, unknown> = {}
  if (op.fontFamily !== undefined) {
    // route to the matching rFonts slot; clearing clears both
    const v = op.fontFamily as string | null
    if (!v) Object.assign(patch, { font: null, fontAscii: null, eastAsiaFont: null })
    else if (isEastAsianFontName(v))
      Object.assign(patch, { font: v, eastAsiaFont: v, eaSlotEmpty: false })
    else patch.fontAscii = v
  }
  if (op.color !== undefined) patch.color = normalizeHex(op.color, op.op, 'color')
  if (op.highlight !== undefined) patch.highlight = op.highlight ?? null
  if (op.fontSize !== undefined) {
    patch.sizeHalfPoints = op.fontSize === null ? null : Math.round((op.fontSize as number) * 2)
  }
  if (op.baseline !== undefined) {
    const v = op.baseline
    patch.vertAlign = v === 'superscript' || v === 'subscript' ? v : null
  }
  return patch
}

/** apply the op's mark-level font fields to [from, to) of a block's text nodes */
function applyFontRange(
  env: RunEnv,
  op: Op,
  boolKeys: string[],
  markPatch: Record<string, unknown>,
  from: number,
  to: number,
  node: PmDocNode,
  contentFrom: number,
): void {
  const { tr, schema } = env
  for (const k of boolKeys) {
    const markType = schema.marks[BOOL_MARK_TYPES[k]]
    if (op[k]) tr.addMark(from, to, markType.create())
    else tr.removeMark(from, to, markType)
  }
  if (op.link !== undefined) {
    const url = safeLinkHref((op.link as { url?: string } | null)?.url)
    if (url) tr.addMark(from, to, schema.marks.link.create({ href: url, rId: null }))
    else tr.removeMark(from, to, schema.marks.link)
  }
  if (Object.keys(markPatch).length === 0) return
  // merge per text node: only the given attrs change, the rest survive
  node.forEach((child, offset) => {
    if (!child.isText) return
    const childFrom = Math.max(contentFrom + offset, from)
    const childTo = Math.min(contentFrom + offset + child.nodeSize, to)
    if (childFrom >= childTo) return
    const existing = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs ?? {}
    // spread keeps every non-listed attr (fontAscii/styleId/rawRPr…) alive
    const merged: Record<string, unknown> = { ...existing, ...markPatch }
    const empty = Object.values(merged).every((v) => v === null)
    if (empty) tr.removeMark(childFrom, childTo, schema.marks.docTextStyle)
    else tr.addMark(childFrom, childTo, schema.marks.docTextStyle.create(merged))
  })
}

export function runSetFont(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  const boolKeys = present(op, Object.keys(BOOL_MARK_TYPES))
  const markPatch = buildTextMarkPatch(op)
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    const before = b.node
    const contentFrom = b.pos + 1
    const from = b.clip?.from ?? contentFrom
    const to = b.clip?.to ?? contentFrom + b.node.content.size
    if (from < to) applyFontRange(env, op, boolKeys, markPatch, from, to, b.node, contentFrom)
    const after = tr.doc.nodeAt(b.pos)
    if (after && !after.eq(before)) {
      changed++
      markChanged(tr, b.pos, ctx)
    }
  }
  return { op: 'setFont', matched: matched.length, changed, skippedProtected }
}

export function runSetParagraphFormat(op: Op, env: RunEnv): OpResult {
  const patch: Record<string, unknown> = {}
  for (const k of present(op, PARA_KEYS)) {
    if (k === 'direction' || k === 'outlineLevel') continue
    if (k === 'shadingFill') patch.shadingFill = normalizeHex(op.shadingFill, op.op, 'shadingFill')
    // the Paragraph dialog's line spacing: a multiple, or an exact / at-least height
    else if (k === 'lineSpacing')
      Object.assign(patch, {
        lineSpacing: op.lineSpacing ?? null,
        lineRule: null,
        lineRawTwips: null,
      })
    else if (k === 'lineExact' || k === 'lineAtLeast')
      Object.assign(patch, {
        lineSpacing: null,
        lineRule: k === 'lineExact' ? 'exact' : 'atLeast',
        lineRawTwips: parseTwips(op[k]),
      })
    else if (k === 'pageBreakBefore') patch.pageBreakBefore = op.pageBreakBefore === true
    // Insert › Drop Cap stores the w:framePr dropCap as this JSON (3 lines unless given)
    else if (k === 'dropCap') {
      const d = op.dropCap as { type: string; lines?: number } | null
      patch.dropCap = d ? JSON.stringify({ type: d.type, lines: d.lines ?? 3 }) : null
    } else if ((PARA_LENGTH_KEYS as readonly string[]).includes(k))
      patch[k] = op[k] == null ? null : parseTwips(op[k])
    else patch[k] = op[k] ?? null
  }
  const direction = op.direction as 'ltr' | 'rtl' | undefined
  const result = applyParagraphPatch(env, op, patch, undefined, direction)
  if (op.outlineLevel === undefined) return result
  // the dialog's Outline level: a body paragraph becomes an outline-only heading (and back)
  const outline = runSetOutlineLevel({ ...op, level: op.outlineLevel }, env)
  // both passes walk the same paragraphs: the larger count is the paragraphs changed
  return { ...result, changed: Math.max(result.changed, outline.changed) }
}

/** UI: raw paragraph attrs (any schema attr, e.g. lineRule / tabStops / dropCap); align also lands on images */
export function runSetParagraphAttrs(op: Op, env: RunEnv): OpResult {
  const attrs = { ...(op.attrs as Record<string, unknown>) }
  return applyParagraphPatch(env, op, attrs, 'align' in attrs ? attrs.align : undefined)
}

/** Word's ribbon indent step: half an inch, in twips */
const INDENT_STEP = 720

/** UI: ribbon increase/decrease indent — list items change level, paragraphs and headings snap to the next half-inch stop */
export function runStepIndent(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const delta = Number(op.delta)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let changed = 0
  for (const b of matched) {
    for (const p of paragraphsIn(b, scoped)) {
      if (p.node.type.name === 'docListItem') {
        const ilvl = Number(p.node.attrs.ilvl) || 0
        const next = Math.min(Math.max(ilvl + delta, 0), 8)
        if (next === ilvl) continue
        tr.setNodeMarkup(p.pos, undefined, changedAttrs(ctx, { ...p.node.attrs, ilvl: next }))
        changed++
        continue
      }
      const cur = Number(p.node.attrs.indentLeft) || 0
      const next =
        delta > 0
          ? Math.floor(cur / INDENT_STEP) * INDENT_STEP + INDENT_STEP
          : Math.max(Math.ceil(cur / INDENT_STEP) * INDENT_STEP - INDENT_STEP, 0)
      if (next === cur) continue
      tr.setNodeMarkup(
        p.pos,
        undefined,
        changedAttrs(ctx, { ...p.node.attrs, indentLeft: next || null }),
      )
      changed++
    }
  }
  return { op: 'stepIndent', matched: matched.length, changed, skippedProtected: 0 }
}

/**
 * UI: Word's Ctrl+T / Ctrl+Shift+T — a hanging indent moves the left indent one
 * stop right while pulling the first line back by the same amount, so
 * continuation lines sit under the body text; the reverse walks it back and
 * only clears the negative first line once the left indent is home.
 */
export function runStepHangingIndent(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const delta = Number(op.delta)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let changed = 0
  for (const b of matched) {
    for (const p of paragraphsIn(b, scoped)) {
      const left = Number(p.node.attrs.indentLeft) || 0
      const nextLeft = Math.max(
        delta > 0
          ? Math.floor(left / INDENT_STEP) * INDENT_STEP + INDENT_STEP
          : Math.ceil(left / INDENT_STEP) * INDENT_STEP - INDENT_STEP,
        0,
      )
      const nextHanging = nextLeft > 0 ? -Math.min(nextLeft, INDENT_STEP) : 0
      if (nextLeft === left && nextHanging === (Number(p.node.attrs.indentFirstLine) || 0)) continue
      tr.setNodeMarkup(
        p.pos,
        undefined,
        changedAttrs(ctx, {
          ...p.node.attrs,
          indentLeft: nextLeft || null,
          indentFirstLine: nextHanging || null,
        }),
      )
      changed++
    }
  }
  return { op: 'stepHangingIndent', matched: matched.length, changed, skippedProtected: 0 }
}

export function runSetHeadingLevel(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const level = Number(op.level)
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    const isHeading = b.node.type.name === 'docHeading'
    if (level === 0 && b.node.type.name === 'docParagraph') continue
    if (level > 0 && isHeading && Number(b.node.attrs.level) === level) continue
    const type = level === 0 ? schema.nodes.docParagraph : schema.nodes.docHeading
    // styleId is tied to the old block role: a heading takes the document's style for
    // its new level (the one the save writes), a body paragraph none
    const styleId = level > 0 ? headingStyleIdFor(env.editor, level) : null
    const attrs: Record<string, unknown> = { ...b.node.attrs, styleId }
    if (level > 0) attrs.level = level
    tr.setNodeMarkup(b.pos, type, changedAttrs(ctx, attrs))
    changed++
  }
  return { op: 'setHeadingLevel', matched: matched.length, changed, skippedProtected }
}

/** UI: Paragraph dialog outline level — a direct w:outlineLvl, the style stays (Word never restyles for it) */
export function runSetOutlineLevel(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const level = Number(op.level)
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scoped = scopedRange(target, sel)
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, scoped)) {
      const name = p.node.type.name
      const isHeading = name === 'docHeading'
      // a styled heading's level belongs to its style; list items have no level slot
      if (isHeading ? !p.node.attrs.outlineOnly : name !== 'docParagraph') continue
      if (level === 0) {
        if (!isHeading) continue
        const { level: _l, outlineOnly: _o, ...rest } = p.node.attrs
        tr.setNodeMarkup(p.pos, schema.nodes.docParagraph, changedAttrs(ctx, rest))
      } else {
        if (isHeading && Number(p.node.attrs.level) === level) continue
        const attrs = { ...p.node.attrs, level, outlineOnly: true }
        tr.setNodeMarkup(p.pos, schema.nodes.docHeading, changedAttrs(ctx, attrs))
      }
      changed++
    }
  }
  return { op: 'setOutlineLevel', matched: matched.length, changed, skippedProtected }
}

/**
 * Every occurrence of `needle` in a block's inline content, also across formatting runs
 * (Word's Find matches "with bold and" over plain, bold and plain runs). Non-text inline
 * nodes break a match. `offset` is relative to the block's content start; `marks` are
 * those of the run the match starts in; `struck` says it touches tracked-deleted text.
 */
function textMatches(
  node: PmDocNode,
  needle: string,
  matchCase: boolean,
  blockDeleted: boolean,
): Array<{ offset: number; marks: PmDocNode['marks']; struck: boolean }> {
  // one character per position: text as-is, any other inline node a separator
  let hay = ''
  const runs: Array<{ offset: number; end: number; marks: PmDocNode['marks']; struck: boolean }> =
    []
  node.forEach((child, offset) => {
    if (child.isText && child.text) {
      runs.push({
        offset,
        end: offset + child.text.length,
        marks: child.marks,
        struck: blockDeleted || child.marks.some((m) => m.type.name === 'del'),
      })
      hay += child.text
    } else {
      hay += '\u0000'.repeat(child.nodeSize)
    }
  })
  // lower-case per character so offsets stay aligned (a few letters change length)
  const fold = (text: string): string =>
    matchCase
      ? text
      : Array.from(text, (ch) => {
          const lower = ch.toLowerCase()
          return lower.length === ch.length ? lower : ch
        }).join('')
  const source = fold(hay)
  const wanted = fold(needle)
  const out: Array<{ offset: number; marks: PmDocNode['marks']; struck: boolean }> = []
  let at = source.indexOf(wanted)
  while (at !== -1) {
    const end = at + wanted.length
    const touched = runs.filter((r) => r.offset < end && r.end > at)
    const first = touched[0]
    if (first) out.push({ offset: at, marks: first.marks, struck: touched.some((r) => r.struck) })
    at = source.indexOf(wanted, end)
  }
  return out
}

export function runFindReplace(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const find = String(op.find)
  const replace = String(op.replace ?? '')
  const matchCase = op.matchCase !== false
  const blocks = op.target ? matchTarget(tr.doc, targetOf(op), sel) : topLevelBlocks(tr.doc)
  const replacements: Array<{
    from: number
    to: number
    marks: PmDocNode['marks']
    text: string
  }> = []
  const touchedIndexes = new Set<number>()
  let skippedProtected = 0
  let skippedDeleted = 0

  const engine = usesFindEngine(op)
  const options = findOptions(op)
  const compiled = engine ? compileFind(find, options) : null
  const query = compiled?.ok ? compiled.query : null
  const del = schema.marks.del
  const scoped = op.target ? scopedRange(targetOf(op), sel) : null
  if (scoped === sel && sel.cells) {
    throw new Error(
      'findReplace: several table cells are selected; select text in one cell, or target the table',
    )
  }
  // a text block carries its clip; inside a table a selected range clips each cell's text
  const inScope = (b: (typeof blocks)[number], from: number, to: number) =>
    insideClip(b, from, to) &&
    (b.node.isTextblock ||
      !scoped ||
      scoped.from === scoped.to ||
      (from >= scoped.from && to <= scoped.to))
  for (const b of blocks) {
    if (b.node.type.name === 'docProtected') {
      if (blockText(b.node).includes(find)) skippedProtected++
      continue
    }
    // a table's paragraphs one by one: matching never crosses a cell or paragraph
    for (const p of paragraphsIn(b, scoped)) {
      const deleted = isTrackedDeleted(b.node) || isTrackedDeleted(p.node)
      if (query) {
        for (const match of findInTextblock(p.node, p.pos, query, options)) {
          if (deleted || (del && tr.doc.rangeHasMark(match.from, match.to, del))) skippedDeleted++
          else if (inScope(b, match.from, match.to)) {
            const text = expandReplacement(replace, match, options.mode!)[0]!
            const marks = tr.doc.nodeAt(match.from)?.marks ?? []
            replacements.push({ from: match.from, to: match.to, marks, text })
            touchedIndexes.add(b.index)
          }
        }
        continue
      }
      for (const match of textMatches(p.node, find, matchCase, deleted)) {
        const from = p.pos + 1 + match.offset
        if (match.struck) {
          skippedDeleted++
        } else if (inScope(b, from, from + find.length)) {
          replacements.push({ from, to: from + find.length, marks: match.marks, text: replace })
          touchedIndexes.add(b.index)
        }
      }
    }
  }

  // apply back-to-front so earlier positions stay valid
  for (const r of [...replacements].reverse()) {
    if (r.text) tr.replaceWith(r.from, r.to, schema.text(r.text, r.marks))
    else tr.delete(r.from, r.to)
  }
  if (touchedIndexes.size > 0) {
    for (const b of topLevelBlocks(tr.doc)) {
      if (touchedIndexes.has(b.index)) markChanged(tr, b.pos, ctx)
    }
  }
  return {
    op: 'findReplace',
    matched: touchedIndexes.size,
    changed: touchedIndexes.size,
    skippedProtected,
    skippedDeleted,
    detail: t('aiCmdReplacedCount', { count: replacements.length }),
  }
}

export function runSetMatchedFont(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const text = String(op.text)
  const matchCase = op.matchCase !== false
  const blocks = op.target ? matchTarget(tr.doc, targetOf(op), sel) : topLevelBlocks(tr.doc)
  const boolKeys = present(op, Object.keys(BOOL_MARK_TYPES))
  const markPatch = buildTextMarkPatch(op)
  const touched = new Set<number>()
  let styledCount = 0
  let skippedProtected = 0
  let skippedDeleted = 0

  for (const b of blocks) {
    if (b.node.type.name === 'docProtected') {
      if (blockText(b.node).includes(text)) skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, null)) {
      const contentFrom = p.pos + 1
      const deleted = isTrackedDeleted(b.node) || isTrackedDeleted(p.node)
      for (const match of textMatches(p.node, text, matchCase, deleted)) {
        const from = contentFrom + match.offset
        const to = from + text.length
        if (match.struck) {
          skippedDeleted++
        } else if (insideClip(b, from, to)) {
          applyFontRange(env, op, boolKeys, markPatch, from, to, p.node, contentFrom)
          styledCount++
          touched.add(b.index)
        }
      }
    }
  }
  // mark steps never shift positions, so block offsets are still valid here
  for (const b of topLevelBlocks(tr.doc)) {
    if (touched.has(b.index)) markChanged(tr, b.pos, ctx)
  }
  return {
    op: 'setMatchedFont',
    matched: touched.size,
    changed: touched.size,
    skippedProtected,
    skippedDeleted,
    detail: String(styledCount),
  }
}

/**
 * Insert › Link / Edit Link / Remove Link on text the op finds: the link mark the
 * link dialog sets ({ href, rId: null, tooltip }), and removal takes the whole link
 * run under the match, as Remove Hyperlink does.
 */
export function runSetLink(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const linkType = schema.marks.link
  const href = op.url === null ? null : safeLinkHref(op.url)
  const target = op.target ? targetOf(op) : null
  const blocks = target ? matchTarget(tr.doc, target, sel) : topLevelBlocks(tr.doc)
  const scopedAll = target ? scopedRange(target, sel) : null
  // a selection-style target links only the selected characters, also inside table cells
  const scoped = scopedAll && scopedAll.from < scopedAll.to ? scopedAll : null
  const inside = (from: number, to: number) => !scoped || (from >= scoped.from && to <= scoped.to)
  const state = { schema, doc: tr.doc } as unknown as Parameters<typeof linkRangeAt>[0]
  const ranges: Array<SelRange & { tooltip: string | null }> = []
  const touched = new Set<number>()
  let skippedProtected = 0
  const text = typeof op.text === 'string' ? op.text : null
  const matchCase = op.matchCase !== false
  for (const b of blocks) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, scopedAll)) {
      const contentFrom = p.pos + 1
      const found: Array<SelRange & { tooltip: string | null }> = []
      if (typeof op.linkedTo === 'string') {
        p.node.forEach((child, offset) => {
          const mark = child.isText ? linkType.isInSet(child.marks) : undefined
          if (mark?.attrs.href !== op.linkedTo) return
          const run = linkRangeAt(state, contentFrom + offset)
          if (run && !found.some((r) => r.from === run.from)) found.push(run)
        })
      } else if (text !== null) {
        const needle = matchCase ? text : text.toLowerCase()
        p.node.forEach((child, offset) => {
          if (!child.isText || !child.text) return
          if (child.marks.some((m) => m.type.name === 'del')) return
          const hay = matchCase ? child.text : child.text.toLowerCase()
          for (
            let at = hay.indexOf(needle);
            at !== -1;
            at = hay.indexOf(needle, at + needle.length)
          ) {
            const from = contentFrom + offset + at
            if (inside(from, from + needle.length))
              found.push({ from, to: from + needle.length, tooltip: null })
          }
        })
      } else if (!scopedAll || scoped) {
        const from = Math.max(contentFrom, scoped?.from ?? contentFrom)
        const to = Math.min(contentFrom + p.node.content.size, scoped?.to ?? Infinity)
        if (from < to) found.push({ from, to, tooltip: null })
      }
      const picked =
        op.occurrence === undefined
          ? found
          : found.slice(Number(op.occurrence) - 1, Number(op.occurrence))
      if (picked.length) touched.add(b.index)
      ranges.push(...picked)
    }
  }
  for (const range of ranges) {
    if (href) {
      const tooltip =
        op.tooltip === undefined ? range.tooltip : ((op.tooltip as string | null) ?? null)
      tr.addMark(range.from, range.to, linkType.create({ href, rId: null, tooltip }))
    } else {
      // Remove Link takes the whole link run the match sits in
      const from = linkRangeAt(state, range.from + 1)?.from ?? range.from
      const to = linkRangeAt(state, range.to - 1)?.to ?? range.to
      tr.removeMark(Math.min(from, range.from), Math.max(to, range.to), linkType)
    }
  }
  for (const b of topLevelBlocks(tr.doc)) if (touched.has(b.index)) markChanged(tr, b.pos, ctx)
  return { op: 'setLink', matched: touched.size, changed: touched.size, skippedProtected }
}

/** Home › Change Case on the targeted text (the selected characters for a partial selection) */
export function runChangeCase(op: Op, env: RunEnv): OpResult {
  const { tr, ctx, sel } = env
  const target = targetOf(op)
  const matched = matchTarget(tr.doc, target, sel)
  const scopedAll = scopedRange(target, sel)
  const scoped = scopedAll && scopedAll.from < scopedAll.to ? scopedAll : null
  const opStart = tr.mapping.maps.length
  const map = (pos: number, assoc: number) => tr.mapping.slice(opStart).map(pos, assoc)
  const struck = (node: PmDocNode) => node.marks.some((m) => m.type.name === 'del')
  const touched = new Set<number>()
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    for (const p of paragraphsIn(b, scopedAll)) {
      const from = Math.max(p.pos + 1, scoped?.from ?? 0)
      const to = Math.min(p.pos + 1 + p.node.content.size, scoped?.to ?? Infinity)
      // positions come from the op's starting document; earlier rewrites may change lengths
      if (
        from < to &&
        rewriteCase(tr, tr.doc, map(from, 1), map(to, -1), op.mode as CaseMode, struck) > 0
      )
        touched.add(b.index)
    }
  }
  for (const b of topLevelBlocks(tr.doc)) if (touched.has(b.index)) markChanged(tr, b.pos, ctx)
  return { op: 'changeCase', matched: matched.length, changed: touched.size, skippedProtected }
}

export function runDeleteBlocks(op: Op, env: RunEnv): OpResult {
  const { tr, schema, sel } = env
  const blocks = topLevelBlocks(tr.doc)
  const matchedAll = matchTarget(tr.doc, targetOf(op), sel)
  // a block that is already a pending deletion cannot be deleted again;
  // skip and report so the model does not retry forever
  const matched = matchedAll.filter((b) => !isTrackedDeleted(b.node))
  const skippedDeleted = matchedAll.length - matched.length
  if (matched.length === blocks.length && matched.length > 0) {
    // doc requires block+: deleting everything leaves one empty paragraph
    tr.replaceWith(0, tr.doc.content.size, schema.nodes.docParagraph.create())
  } else {
    for (const b of [...matched].sort((a, z) => z.pos - a.pos)) {
      tr.delete(b.pos, b.pos + b.node.nodeSize)
    }
  }
  return {
    op: 'deleteBlocks',
    matched: matchedAll.length,
    changed: matched.length,
    skippedProtected: 0,
    skippedDeleted,
  }
}

export function runMoveBlocks(op: Op, env: RunEnv): OpResult {
  const { tr, ctx } = env
  const blockIndexes = op.blockIndexes as number[]
  const afterBlockIndex = Number(op.afterBlockIndex)
  const blocks = topLevelBlocks(tr.doc)
  const movedSet = new Set(blockIndexes)
  const outOfRange = blockIndexes.filter((i) => i >= blocks.length)
  if (outOfRange.length > 0) {
    throw new Error(`moveBlocks: block indexes out of range ${outOfRange.join(', ')}`)
  }
  if (afterBlockIndex >= blocks.length) {
    throw new Error(`moveBlocks: afterBlockIndex out of range ${afterBlockIndex}`)
  }
  if (movedSet.has(afterBlockIndex)) {
    throw new Error('moveBlocks: afterBlockIndex must not be one of the moved blocks')
  }

  // moved blocks keep document order; aiChanged marks the landing highlight
  const moved = [...movedSet]
    .sort((a, z) => a - z)
    .map((i) => {
      const node = blocks[i].node
      if (node.type.name === 'docProtected' || !wantsAiMark(ctx)) return node
      return node.type.create({ ...node.attrs, aiChanged: true }, node.content, node.marks)
    })
  const rest = blocks.filter((b) => !movedSet.has(b.index))
  let insertAt = 0
  if (afterBlockIndex >= 0) {
    insertAt = rest.findIndex((b) => b.index === afterBlockIndex) + 1
  }
  const children = [
    ...rest.slice(0, insertAt).map((b) => b.node),
    ...moved,
    ...rest.slice(insertAt).map((b) => b.node),
  ]
  tr.replaceWith(0, tr.doc.content.size, children)
  return { op: 'moveBlocks', matched: moved.length, changed: moved.length, skippedProtected: 0 }
}

export function runSetList(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  const kind = op.kind === 'number' ? 'ordered' : 'bullet'
  const numId = ctx.numIds?.[kind] ?? null
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    // headings keep their role; converting them to list items would drop the level
    if (b.node.type.name === 'docHeading') continue
    if (b.node.type.name === 'docListItem') {
      if (b.node.attrs.kind === kind) continue
      tr.setNodeMarkup(
        b.pos,
        undefined,
        changedAttrs(ctx, { ...b.node.attrs, kind, numId: numId ?? b.node.attrs.numId }),
      )
      changed++
      continue
    }
    tr.setNodeMarkup(
      b.pos,
      schema.nodes.docListItem,
      changedAttrs(ctx, { ...b.node.attrs, styleId: null, kind, numId, ilvl: 0 }),
    )
    changed++
  }
  return { op: 'setList', matched: matched.length, changed, skippedProtected }
}

export function runClearList(op: Op, env: RunEnv): OpResult {
  const { tr, schema, ctx, sel } = env
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  let changed = 0
  let skippedProtected = 0
  for (const b of matched) {
    if (b.node.type.name === 'docProtected') {
      skippedProtected++
      continue
    }
    if (b.node.type.name !== 'docListItem') continue
    tr.setNodeMarkup(
      b.pos,
      schema.nodes.docParagraph,
      changedAttrs(ctx, { ...b.node.attrs, styleId: null }),
    )
    changed++
  }
  return { op: 'clearList', matched: matched.length, changed, skippedProtected }
}

export function runSetImageProperties(op: Op, env: RunEnv): OpResult {
  const { tr, sel } = env
  const matched = matchTarget(tr.doc, targetOf(op), sel)
  let changed = 0
  for (const b of matched) {
    if (b.node.type.name !== 'docProtected' || b.node.attrs.blockType !== 'image') continue
    const attrs: Record<string, unknown> = { ...b.node.attrs }
    if (op.align !== undefined) attrs.imageAlign = op.align ?? null
    const wantW = (op.widthPx as number | null | undefined) ?? null
    const wantH = (op.heightPx as number | null | undefined) ?? null
    const curW = Number(b.node.attrs.imageWidthPx) || null
    const curH = Number(b.node.attrs.imageHeightPx) || null
    if (wantW && wantH) {
      attrs.imageWidthPx = Math.round(wantW)
      attrs.imageHeightPx = Math.round(wantH)
    } else if (wantW && curW && curH) {
      attrs.imageWidthPx = Math.round(wantW)
      attrs.imageHeightPx = Math.round((wantW * curH) / curW)
    } else if (wantH && curW && curH) {
      attrs.imageHeightPx = Math.round(wantH)
      attrs.imageWidthPx = Math.round((wantH * curW) / curH)
    }
    // the Picture tab's Rotate / Flip / Wrap Text store exactly these attrs
    if (op.rotation !== undefined) attrs.imageRotDeg = Number(op.rotation) || null
    if (op.flipH !== undefined) attrs.imageFlipH = op.flipH === true
    if (op.flipV !== undefined) attrs.imageFlipV = op.flipV === true
    if (op.wrap !== undefined) attrs.imageWrap = PICTURE_WRAPS[String(op.wrap)] ?? null
    // save-side patching needs both dimensions; a lone dimension with unknown
    // original size cannot be scaled and is skipped
    const dirty = Object.keys(attrs).some((k) => attrs[k] !== b.node.attrs[k])
    if (!dirty) continue
    tr.setNodeMarkup(b.pos, undefined, attrs)
    changed++
  }
  return { op: 'setImageProperties', matched: matched.length, changed, skippedProtected: 0 }
}

export function runInsertToc(op: Op, env: RunEnv): OpResult {
  const { tr, schema } = env
  const afterBlockIndex = Number(op.afterBlockIndex)
  const blocks = topLevelBlocks(tr.doc)
  const entries: TocEntry[] = []
  for (const b of blocks) {
    if (b.node.type.name === 'docHeading' && b.node.textContent.trim()) {
      entries.push({ level: Number(b.node.attrs.level) || 1, text: b.node.textContent })
    }
  }
  if (entries.length === 0) {
    throw new Error(
      'insertToc: the document has no headings (levels 1-6), cannot generate a table of contents',
    )
  }
  if (afterBlockIndex >= blocks.length) {
    throw new Error(`insertToc: afterBlockIndex out of range ${afterBlockIndex}`)
  }
  // one protected block per TOC line (same shape as the ribbon's TOC button);
  // the begin fldChar is dirty so Word recalculates page numbers on open
  const nodes = generateTocFieldXml(entries).map((xml, i) =>
    schema.nodes.docProtected.create({
      docxIndex: null,
      blockType: 'passthrough',
      label: 'TOC field',
      genXml: xml,
      fieldDisplay: { kind: 'tocLine', left: entries[i].text, right: '', level: entries[i].level },
    }),
  )
  const pos =
    afterBlockIndex === -1 ? 0 : blocks[afterBlockIndex].pos + blocks[afterBlockIndex].node.nodeSize
  tr.insert(pos, nodes)
  return { op: 'insertToc', matched: entries.length, changed: nodes.length, skippedProtected: 0 }
}
