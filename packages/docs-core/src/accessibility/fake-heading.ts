// SPDX-License-Identifier: Apache-2.0
// The fake_heading rule (docs/spec/document-accessibility.md, Part A): a body paragraph that is
// dressed as a heading (short, alone, bold or enlarged, before body text) but is not one, so the
// navigation pane, the table of contents and a screen reader's heading list miss it.
import type { Node as DocNode } from '@tiptap/pm/model'
import type { DocDefaults, StyleInfo } from '@gladoffice/docx-engine'
import { headingLevelOf, visibleText } from '../editor/headings'

const BODY_STYLE = /^(normal|body text|text body|standard|default( paragraph style)?)$/i
const MAX_CHARS = 80
const MAX_WORDS = 12
/** an enlarged line: its text at least this many times the body size */
const ENLARGED = 1.3
/** a sentence, or a label that leads into what follows ("Attendees:") */
const SENTENCE_END = /[.,;:。，；：]$/

interface Look {
  index: number
  /** short, alone on its line and emphasised as a whole */
  emphasised: boolean
  /** a fake heading if a body paragraph follows */
  candidate: boolean
  bold: boolean
  /** the smallest text size, half-points */
  size: number
  text: string
  body: boolean
}

interface FakeHeading {
  index: number
  /** the level its place and size give it */
  level: number
  /** what makes it look like one */
  how: string
}

export function fakeHeadings(
  top: DocNode,
  styles: ReadonlyMap<string, StyleInfo>,
  docDefaults: DocDefaults | undefined,
): FakeHeading[] {
  const fallback = [...styles.values()].find((s) => s.type === 'paragraph' && s.isDefault)
  const baseSize = fallback?.display?.sizeHalfPoints ?? docDefaults?.sizeHalfPoints ?? 20
  const styleOf = (node: DocNode): StyleInfo | undefined => {
    const id = node.attrs.styleId
    return typeof id === 'string' ? (styles.get(id) ?? fallback) : fallback
  }
  const bodyStyle = (node: DocNode) => {
    // a list item's style is no body style by name (List Number), a numbered heading's no body
    if (node.type.name === 'docListItem') return !headingLevelOf(node.type.name, node.attrs, styles)
    const style = styleOf(node)
    return !style || style === fallback || BODY_STYLE.test(style.name)
  }
  const bodySize = commonBodySize(top, styleOf, baseSize, bodyStyle)
  const looks: Look[] = []
  top.forEach((node, _offset, index) =>
    looks.push(look(node, index, styleOf, baseSize, bodySize, bodyStyle)),
  )
  const found: Look[] = []
  for (const [i, l] of looks.entries()) {
    if (!l.candidate) continue
    const next = looks.slice(i + 1).find((n) => n.text !== '' || !n.body)
    if (next?.body && next.text !== '' && !next.emphasised) found.push(l)
  }
  // the largest enlarged size is level 1, the next 2 …; bold-only lines one level below
  const sizes = [
    ...new Set(found.filter((l) => l.size >= bodySize * ENLARGED).map((l) => l.size)),
  ].sort((a, b) => b - a)
  const real = top.children.flatMap((n) => headingLevelOf(n.type.name, n.attrs, styles) ?? [])
  // a line that is only bold never stands beside the first level of the headings there are
  const above = Math.max(sizes.length, real.length ? Math.min(...real) : 0)
  return found.map((l) => {
    const rank = sizes.indexOf(l.size)
    const level = Math.min(6, (rank >= 0 ? rank : above) + 1)
    const how = [
      ...(l.bold ? ['bold'] : []),
      ...(l.size >= bodySize * ENLARGED
        ? [`${l.size / 2} pt against ${bodySize / 2} pt body text`]
        : []),
    ].join(', ')
    return { index: l.index, level, how }
  })
}

/** a body block's text runs: size and bold of each run with visible text */
function runs(
  node: DocNode,
  style: StyleInfo | undefined,
  baseSize: number,
): { chars: number; size: number; bold: boolean }[] {
  const out: { chars: number; size: number; bold: boolean }[] = []
  node.descendants((child) => {
    if (!child.isText || !child.text?.trim()) return
    if (child.marks.some((mark) => mark.attrs.vanish || mark.type.name === 'del')) return
    let size = style?.display?.sizeHalfPoints ?? baseSize
    let bold = style?.display?.bold === true
    for (const mark of child.marks) {
      if (mark.type.name === 'bold') bold = true
      if (mark.type.name === 'docTextStyle') {
        if (typeof mark.attrs.sizeHalfPoints === 'number') size = mark.attrs.sizeHalfPoints
        if (mark.attrs.boldOff) bold = false
      }
    }
    out.push({ chars: child.text.trim().length, size, bold })
  })
  return out
}

/** the commonest text size of body paragraphs, by characters */
function commonBodySize(
  top: DocNode,
  styleOf: (node: DocNode) => StyleInfo | undefined,
  baseSize: number,
  bodyStyle: (node: DocNode) => boolean,
): number {
  const bySize = new Map<number, number>()
  top.forEach((node) => {
    if (node.type.name !== 'docParagraph' || !bodyStyle(node)) return
    for (const run of runs(node, styleOf(node), baseSize))
      bySize.set(run.size, (bySize.get(run.size) ?? 0) + run.chars)
  })
  let best = baseSize
  let most = 0
  for (const [size, chars] of bySize)
    if (chars > most) {
      best = size
      most = chars
    }
  return best
}

function look(
  node: DocNode,
  index: number,
  styleOf: (node: DocNode) => StyleInfo | undefined,
  baseSize: number,
  bodySize: number,
  bodyStyle: (node: DocNode) => boolean,
): Look {
  const name = node.type.name
  const paragraph = name === 'docParagraph' || name === 'docListItem'
  const body = paragraph && bodyStyle(node)
  const seen = visibleText(node, false)
  const text = seen.trim()
  const parts = paragraph ? runs(node, styleOf(node), baseSize) : []
  const bold = parts.length > 0 && parts.every((p) => p.bold)
  const size = parts.length ? Math.min(...parts.map((p) => p.size)) : bodySize
  // a tab lays out columns (a header row typed with tabs), a break a second line
  let lineBreak = seen.includes('\t')
  node.descendants((child) => {
    if (child.type.name === 'hardBreak') lineBreak = true
  })
  const emphasised =
    body &&
    text !== '' &&
    text.length <= MAX_CHARS &&
    text.split(/\s+/).length <= MAX_WORDS &&
    !lineBreak &&
    !SENTENCE_END.test(text) &&
    (bold || size >= bodySize * ENLARGED)
  const a = node.attrs
  const candidate =
    emphasised &&
    name === 'docParagraph' &&
    /\p{L}/u.test(text) &&
    !a.shadingFill &&
    !a.borders &&
    !a.frame &&
    !a.dropCap
  return { index, emphasised, candidate, bold, size, text, body }
}
