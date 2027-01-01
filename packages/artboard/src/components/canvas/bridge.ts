// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import { createContext } from 'svelte'
import { fontStack } from '@gladoffice/fonts/fallback'
import type { TextAlign, TextElement, TextParagraph } from '../../types'
import { keepsWords } from '../../text/korean'
import { verticalShift } from '../../text/runs'
import { axesCss } from '../../text/axes'

/** keyboard text styles the in-place editor handles itself (Ctrl/Cmd+B/I/U) */
export type TextToggle = 'bold' | 'italic' | 'underline' | 'strike' | 'superscript' | 'subscript'

/**
 * How the live canvas talks to the pure renderers: measured text heights, image aspects and
 * in-place text editing flow back into the model. Absent everywhere else (thumbnails, export).
 */
interface RenderBridge {
  /** id of the text element being edited in place */
  readonly editingTextId: string | null
  /** changes when the edited text was restyled from outside its box (re-render the runs) */
  readonly textRevision: number
  /** the last selection inside the editing box, as plain-text offsets */
  readonly textSelection: { start: number; end: number } | null
  /** the language of the document's text, for the editor's spell check */
  textLang?(): string
  onTextHeight(id: string, height: number): void
  /** the text's height is measured while it is edited in place too (a text in auto layout) */
  measuresWhileEditing?(id: string): boolean
  /** a shrinking text box's new scale (Shrink text on overflow); not an undo step */
  onTextFit?(id: string, fit: { fontScale: number; lnSpcReduction: number }): void
  /** true once for a shrinking box whose scale was computed before it was drawn */
  takeTextFitCheck?(id: string): boolean
  onImageAspect(id: string, aspect: number): void
  onTextInput(id: string, paragraphs: TextParagraph[]): void
  /** the user chose this box's direction, so typing no longer sets it */
  directedByHand?(id: string): boolean
  /** Tab in the text editor: true when the host moved on (table cells) */
  onTextTab?(id: string, back: boolean): boolean
  /** Ctrl/⌘+Enter: the next placeholder (or a new slide); true when it moved on */
  onTextNext?(id: string): boolean
  onTextSelection(id: string, range: { start: number; end: number }): void
  onTextToggle(id: string, style: TextToggle): void
  /** fine: 1 pt (Ctrl+] and Ctrl+[) instead of the next listed size */
  onTextFontStep?(id: string, dir: 1 | -1, fine?: boolean): void
  /** Ctrl/⌘+Z, Ctrl/⌘+Y and Ctrl/⌘+Shift+Z in the box: the edit session's own history */
  onTextHistory?(redo: boolean): void
  /** Ctrl/⌘+K in the box: the Link popover for the selected text */
  onTextLink?(): void
  /** Ctrl/⌘+L/E/R/J and Alt+Shift+Left/Right: the paragraphs at the selection */
  onTextParagraph?(id: string, command: { align: TextAlign } | { indent: 1 | -1 }): void
}

export const [getRenderBridge, setRenderBridge, hasRenderBridge] = createContext<RenderBridge>()

/**
 * the text box's CSS (shared by the static text and the in-place editor). `strokeBehind`, a
 * caption's: the outline is drawn behind the letters, not over them as a document's text has it
 * (and as PowerPoint draws it).
 */
export function textCss(el: TextElement & { strokeBehind?: boolean }): string {
  // with runs, each run span draws its own decoration (a parent's cannot be switched off)
  const decoration =
    (!el.paragraphs &&
      [el.underline && 'underline', el.strike && 'line-through'].filter(Boolean).join(' ')) ||
    'none'
  return [
    `font-family:${fontStack(el.fontFamily)}`,
    `font-size:${el.fontSize}px`,
    `font-weight:${el.fontWeight}`,
    `font-style:${el.italic ? 'italic' : 'normal'}`,
    // width and variable axes; optical sizes never automatic (fonts.md, Italics and axes)
    ...axesCss(el),
    'font-optical-sizing:none',
    `text-decoration:${decoration}`,
    `text-align:${el.align}`,
    `line-height:${el.lineHeight}`,
    `letter-spacing:${el.letterSpacing}em`,
    `color:${el.color}`,
    `text-transform:${el.textTransform ?? 'none'}`,
    el.backgroundColor && `background-color:${el.backgroundColor}`,
    textShadowCss(el),
    el.strokeWidth && el.strokeColor && `-webkit-text-stroke:${el.strokeWidth}px ${el.strokeColor}`,
    el.strokeBehind && 'paint-order:stroke',
    // Wrap text in shape off: each paragraph stays on one line
    el.wrap === false ? 'white-space:pre' : 'white-space:pre-wrap',
    keepsWords(el.text) ? 'word-break:keep-all;overflow-wrap:anywhere' : 'word-break:break-word',
    ...cjkWrapCss(el),
    'width:100%',
    // internal margins pad the text inside its box (measured with it)
    ...insetCss(el),
    // vertical text and columns fill the whole box
    ...directionCss(el),
    // a fixed-height box places its text block (which keeps its own height) top, middle or bottom
    ...(el.vertical || (el.columns ?? 1) > 1 ? [] : verticalCss(el)),
  ]
    .filter(Boolean)
    .join(';')
}

/** the shadow, then the glow as two halo layers (design-styles.md, Text glow) */
function textShadowCss(el: TextElement): string | undefined {
  const layers = [
    el.shadow && `${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${el.shadow.color}`,
    ...glowLayers(el, (blur, color) => `0 0 ${blur}px ${color}`),
  ].filter(Boolean)
  return layers.length ? `text-shadow:${layers.join(', ')}` : undefined
}

/** a glow's two halo layers, each blurred `size / 2` px, as `layer(blur, colour)` writes them */
export function glowLayers(
  el: Pick<TextElement, 'glow'>,
  layer: (blur: number, color: string) => string,
): string[] {
  const g = el.glow
  return g ? [layer(g.size / 2, g.color), layer(g.size / 2, g.color)] : []
}

const CJK_TEXT = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/
const BALANCED_ROLES = new Set(['title', 'subtitle', 'heading'])

/**
 * CJK line breaking (docs/spec/agent-editors.md, CJK line breaking): strict kinsoku, no
 * lone character on the last line, balanced headings. Browsers without `text-wrap`
 * ignore it.
 */
function cjkWrapCss(el: TextElement): string[] {
  if (el.wrap === false || !CJK_TEXT.test(el.text ?? '')) return []
  return [
    'line-break:strict',
    BALANCED_ROLES.has(el.role ?? '') ? 'text-wrap:balance' : 'text-wrap:pretty',
  ]
}

/** a text box's internal margins (docs/spec/editors.md, Text box options) */
function insetCss(el: TextElement): string[] {
  const i = el.insets
  if (!i || !(i.l || i.t || i.r || i.b)) return []
  return [`padding:${i.t}px ${i.r}px ${i.b}px ${i.l}px`, 'box-sizing:border-box']
}

/** PowerPoint's text direction and columns (docs/spec/editors.md, Text direction) */
function directionCss(el: TextElement): string[] {
  const out: string[] = []
  if (el.vertical) {
    out.push('writing-mode:vertical-rl', 'height:100%')
    if (el.vertical === 'stacked') out.push('text-orientation:upright')
    if (el.vertical === 'vert270') out.push('transform:rotate(180deg)')
  }
  if ((el.columns ?? 1) > 1)
    out.push(
      `column-count:${el.columns}`,
      `column-gap:${el.columnGap ?? 0}px`,
      'column-fill:auto',
      'height:100%',
    )
  return out
}

function verticalCss(el: TextElement): string[] {
  const shift = verticalShift(el)
  if (!shift) return []
  return ['position:relative', `top:${shift * 100}%`, `transform:translateY(-${shift * 100}%)`]
}

export function shadowFilter(shadow?: { x: number; y: number; blur: number; color: string }) {
  return shadow && `drop-shadow(${shadow.x}px ${shadow.y}px ${shadow.blur}px ${shadow.color})`
}
