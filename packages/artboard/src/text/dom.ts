// SPDX-License-Identifier: Apache-2.0
import { fontStack } from '@gladoffice/fonts/fallback'
import type { ParagraphProps, TextElement, TextParagraph, TextRun, TextRunStyle } from '../types'
import { isList, LIST_INDENT } from './list'
import {
  hasOverrides,
  paragraphProps,
  resolveStyle,
  runOverrides,
  RUN_STYLE_KEYS,
  textParagraphs,
} from './runs'

/**
 * Between the in-place text editor (a contenteditable box) and the run model. The editor
 * DOM is one block per paragraph and one span per run; a run span carries its overrides
 * as JSON in `data-run` and as inline CSS. Reading accepts whatever the browser made of
 * that while typing: blocks and `<br>` end lines, a trailing `<br>` in a block only keeps
 * an empty line open, and a text node's style comes from its nearest run span (plus
 * `<b>`/`<i>`/`<u>`/`<s>` if a browser inserted them).
 */

/** superscript and subscript size (PowerPoint draws them at about two thirds) */
export const SCRIPT_SIZE = 0.66
const round2 = (v: number) => Math.round(v * 100) / 100

/** the CSS of a run span: its overrides, and the resolved decoration when the box has runs */
export function runCss(el: TextElement, run: TextRunStyle): string {
  const r = run
  const resolved = resolveStyle(el, run)
  const decoration = [resolved.underline && 'underline', resolved.strike && 'line-through']
    .filter(Boolean)
    .join(' ')
  return [
    r.fontFamily !== undefined && `font-family:${fontStack(r.fontFamily)}`,
    r.fontSize !== undefined && `font-size:${r.fontSize}px`,
    r.fontWeight !== undefined && `font-weight:${r.fontWeight}`,
    r.fontStretch !== undefined && `font-stretch:${r.fontStretch}%`,
    r.italic !== undefined && `font-style:${r.italic ? 'italic' : 'normal'}`,
    r.letterSpacing !== undefined && `letter-spacing:${r.letterSpacing}em`,
    r.textTransform !== undefined && `text-transform:${r.textTransform}`,
    r.color !== undefined && `color:${r.color}`,
    r.highlight && `background-color:${r.highlight}`,
    decoration && `text-decoration:${decoration}`,
    // superscript and subscript: raised or lowered at PowerPoint's 2/3 size
    resolved.baseline !== 'none' &&
      `vertical-align:${resolved.baseline};font-size:${round2(resolved.fontSize * SCRIPT_SIZE)}px;line-height:0`,
  ]
    .filter(Boolean)
    .join(';')
}

/** the CSS of a paragraph block: its own alignment, spacing and list level */
export function paragraphCss(p: ParagraphProps): string {
  return [
    p.align && `text-align:${p.align}`,
    // padding, not margins: PowerPoint adds space before and after, CSS margins collapse
    p.spaceBefore && `padding-top:${p.spaceBefore}px`,
    p.spaceAfter && `padding-bottom:${p.spaceAfter}px`,
    p.marker
      ? `padding-inline-start:${p.marker.x}px`
      : p.level && `padding-inline-start:${p.level * LIST_INDENT}em`,
    p.rtl && 'direction:rtl',
  ]
    .filter(Boolean)
    .join(';')
}

/** the `data-para` value of a paragraph block, or undefined when it sets nothing */
export function paragraphData(p: TextParagraph): string | undefined {
  const own = paragraphProps(p as unknown as Record<string, unknown>)
  return Object.keys(own).length ? JSON.stringify(own) : undefined
}

/** the `data-run` value of a run span: its overrides (`{}` for a run in the base style) */
export function runData(run: TextRunStyle): string {
  return JSON.stringify(runOverrides(run))
}

/** Fill the editing box with the element's paragraphs. */
export function writeEditorDom(host: HTMLElement, el: TextElement): void {
  const doc = host.ownerDocument
  const styled = !!el.paragraphs
  const inList = isList(el)
  const span = (run: TextRun, child: Node) => {
    if (!styled) return child
    const s = doc.createElement('span')
    if (hasOverrides(run)) s.dataset.run = runData(run)
    const css = runCss(el, run)
    if (css) s.style.cssText = css
    s.append(child)
    return s
  }
  host.replaceChildren(
    ...textParagraphs(el).map((p) => {
      const div = doc.createElement('div')
      // a paragraph's properties ride on its block, so Enter copies them to the new one
      const data = paragraphData(p)
      if (data) {
        div.dataset.para = data
        div.style.cssText = paragraphCss(JSON.parse(data) as ParagraphProps)
      }
      const list = p.marker ? (p.marker.numType ? 'number' : 'bullet') : el.listStyle
      if (list && list !== 'none' && !p.marker?.soft) {
        div.dataset.listItem = list
        // its marker while it is typed into, inline: no stylesheet in the editor's opening
        div.style.display = 'list-item'
        div.style.listStyleType = list === 'number' ? 'decimal' : 'disc'
        div.style.listStylePosition = 'outside'
      }
      if (inList) {
        // the text starts where it does on the slide, on the side of its direction; a margin,
        // as an outside marker hangs before it
        div.style.marginInlineStart = p.marker
          ? `${p.marker.indent}px`
          : `${round2((1 + (p.level ?? 0)) * LIST_INDENT)}em`
        div.style.paddingInlineStart = ''
      }
      const runs = p.runs.filter((r) => r.text.length > 0)
      if (!runs.length) div.append(span(p.runs[0] ?? { text: '' }, doc.createElement('br')))
      else for (const r of runs) div.append(span(r, doc.createTextNode(r.text)))
      return div
    }),
  )
  spaceEditorDom(host)
}

/** Each block's space before and after, as `laidParagraphs`: Enter and Backspace change which
 *  block is the first and the last. */
export function spaceEditorDom(host: HTMLElement): void {
  for (const div of host.children as Iterable<HTMLElement>) {
    if (!div.dataset.para) continue
    const p = JSON.parse(div.dataset.para) as ParagraphProps
    div.style.paddingTop = p.spaceBefore && div.previousSibling ? `${p.spaceBefore}px` : ''
    div.style.paddingBottom = p.spaceAfter && div.nextSibling ? `${p.spaceAfter}px` : ''
  }
}

const BLOCK = new Set([
  'DIV',
  'P',
  'LI',
  'UL',
  'OL',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'BLOCKQUOTE',
  'PRE',
  'SECTION',
  'ARTICLE',
])
const isBlock = (n: Node) => n.nodeType === 1 && BLOCK.has(n.nodeName)

/** something after this node (in its block) still puts content on the line */
function hasContent(n: Node): boolean {
  if (n.nodeType === 3) return (n as Text).data.length > 0
  if (n.nodeType !== 1) return false
  const e = n as Element
  return (
    e.nodeName === 'BR' || isBlock(e) || (e.textContent ?? '').length > 0 || !!e.querySelector('br')
  )
}

/** a `<br>` that is the last thing in its block only holds the line open */
function isPlaceholderBr(br: Node, host: Node): boolean {
  let n: Node = br
  for (;;) {
    for (let s = n.nextSibling; s; s = s.nextSibling) if (hasContent(s)) return false
    const p = n.parentNode
    if (!p || p === host || isBlock(p)) return true
    n = p
  }
}

const TAG_STYLE: Record<string, TextRunStyle> = {
  B: { fontWeight: 700 },
  STRONG: { fontWeight: 700 },
  I: { italic: true },
  EM: { italic: true },
  U: { underline: true },
  S: { strike: true },
  STRIKE: { strike: true },
  DEL: { strike: true },
  SUP: { baseline: 'super' },
  SUB: { baseline: 'sub' },
}

function styleOf(node: Node, host: Node): TextRunStyle {
  const chain: Element[] = []
  for (let n = node.parentNode; n && n !== host; n = n.parentNode)
    if (n.nodeType === 1) chain.unshift(n as Element)
  let style: TextRunStyle = {}
  for (const e of chain) {
    const data = (e as HTMLElement).dataset?.run
    if (data) {
      try {
        style = { ...style, ...runOverrides(JSON.parse(data) as TextRunStyle) }
      } catch {
        // a damaged attribute styles nothing
      }
    }
    if (TAG_STYLE[e.nodeName]) style = { ...style, ...TAG_STYLE[e.nodeName] }
  }
  return style
}

const sameStyle = (a: TextRunStyle, b: TextRunStyle) => RUN_STYLE_KEYS.every((k) => a[k] === b[k])

/**
 * Walk the editing box in document order. `onPoint(node, offset, position)` is called at
 * every DOM boundary point with its plain-text offset.
 */
function walk(
  host: Node,
  onPoint?: (node: Node, offset: number, position: number) => void,
): { paragraphs: TextParagraph[]; length: number } {
  const lines: TextRun[][] = []
  /** the properties of each line's paragraph block */
  const props: ParagraphProps[] = []
  let block: ParagraphProps = {}
  let cur: TextRun[] | null = null
  let len = 0
  const here = () => (cur ? len : lines.length ? len + 1 : 0)
  const open = () => {
    if (lines.length) len += 1
    cur = []
    lines.push(cur)
    props.push(block)
    return cur
  }
  const append = (ch: string, style: TextRunStyle) => {
    const line = cur ?? open()
    const last = line[line.length - 1]
    if (last && sameStyle(last, style)) last.text += ch
    else line.push({ text: ch, ...style })
    len += 1
  }
  /** a line break; an empty line keeps the style of what made it */
  const lineBreak = (style: TextRunStyle) => {
    if (!cur) open().push({ text: '', ...style })
    cur = null
  }

  const visit = (node: Node) => {
    if (node.nodeType === 3) {
      const data = (node as Text).data
      const style = styleOf(node, host)
      for (let k = 0; k <= data.length; k++) {
        onPoint?.(node, k, here())
        if (k === data.length) break
        if (data[k] === '\n') lineBreak(style)
        else append(data[k] === ' ' ? ' ' : data[k], style)
      }
      return
    }
    if (node.nodeType !== 1) return
    if (node.nodeName === 'BR') {
      if (isPlaceholderBr(node, host)) {
        if (!cur) open().push({ text: '', ...styleOf(node, host) })
        cur = null
      } else lineBreak(styleOf(node, host))
      return
    }
    const isParagraph = node !== host && isBlock(node)
    const outer = block
    if (isParagraph) {
      cur = null
      const data = (node as HTMLElement).dataset?.para
      if (data) {
        try {
          block = paragraphProps(JSON.parse(data) as Record<string, unknown>)
        } catch {
          // a damaged attribute sets nothing
        }
      }
    }
    const kids = Array.from(node.childNodes)
    kids.forEach((kid, i) => {
      onPoint?.(node, i, here())
      visit(kid)
    })
    onPoint?.(node, kids.length, here())
    if (isParagraph) {
      cur = null
      block = outer
    }
  }
  visit(host)
  const paragraphs = lines.length
    ? lines.map((runs, i) => ({ ...props[i], runs }))
    : [{ runs: [{ text: '' }] }]
  return { paragraphs, length: len }
}

/** Read the editing box back into paragraphs of runs (overrides only). */
export function readEditorDom(host: HTMLElement): TextParagraph[] {
  return walk(host).paragraphs
}

/** The selection inside the box as plain-text offsets (null when it is elsewhere). */
export function selectionOffsets(
  host: HTMLElement,
  sel: Selection | null,
): { start: number; end: number } | null {
  if (!sel || !sel.rangeCount) return null
  const range = sel.getRangeAt(0)
  if (!host.contains(range.startContainer) || !host.contains(range.endContainer)) return null
  let start: number | undefined
  let end: number | undefined
  const { length } = walk(host, (node, offset, pos) => {
    if (start === undefined && node === range.startContainer && offset === range.startOffset)
      start = pos
    if (end === undefined && node === range.endContainer && offset === range.endOffset) end = pos
  })
  const clamp = (v: number | undefined) => Math.min(v ?? length, length)
  const s = clamp(start)
  return { start: s, end: Math.max(s, clamp(end)) }
}

/** Select [start, end) in the box (a caret when they are equal). */
export function selectOffsets(host: HTMLElement, start: number, end: number): void {
  type Point = [Node, number]
  // prefer text positions; at a run boundary the caret stays with the text before it
  let a: Point | undefined
  let b: Point | undefined
  let fallbackA: Point | undefined
  let fallbackB: Point | undefined
  let last: Point = [host, host.childNodes.length]
  walk(host, (node, offset, pos) => {
    const text = node.nodeType === 3
    if (pos === start) {
      if (text) a ??= [node, offset]
      else fallbackA ??= [node, offset]
    }
    if (pos === end) {
      if (text) b ??= [node, offset]
      else fallbackB ??= [node, offset]
    }
    last = [node, offset]
  })
  const from = a ?? fallbackA ?? last
  const to = b ?? fallbackB ?? last
  const sel = host.ownerDocument.getSelection()
  if (!sel) return
  const range = host.ownerDocument.createRange()
  range.setStart(from[0], from[1])
  range.setEnd(to[0], to[1])
  sel.removeAllRanges()
  sel.addRange(range)
}
