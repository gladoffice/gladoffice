// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import { createContext } from 'svelte'
import type { TextElement } from '../../types'

/**
 * How the live canvas talks to the pure renderers: measured text heights, image aspects and
 * in-place text editing flow back into the model. Absent everywhere else (thumbnails, export).
 */
export interface RenderBridge {
  /** id of the text element being edited in place */
  readonly editingTextId: string | null
  onTextHeight(id: string, height: number): void
  onImageAspect(id: string, aspect: number): void
  onTextInput(id: string, text: string): void
}

export const [getRenderBridge, setRenderBridge, hasRenderBridge] = createContext<RenderBridge>()

/** marker column width for bulleted / numbered text */
export const LIST_INDENT = '1.4em'

/** the text box's CSS (shared by the static text and the in-place editor) */
export function textCss(el: TextElement): string {
  const decoration =
    [el.underline && 'underline', el.strike && 'line-through'].filter(Boolean).join(' ') || 'none'
  return [
    `font-family:'${el.fontFamily}', sans-serif`,
    `font-size:${el.fontSize}px`,
    `font-weight:${el.fontWeight}`,
    `font-style:${el.italic ? 'italic' : 'normal'}`,
    `text-decoration:${decoration}`,
    `text-align:${el.align}`,
    `line-height:${el.lineHeight}`,
    `letter-spacing:${el.letterSpacing}em`,
    `color:${el.color}`,
    `text-transform:${el.textTransform ?? 'none'}`,
    el.backgroundColor && `background-color:${el.backgroundColor}`,
    el.shadow &&
      `text-shadow:${el.shadow.x}px ${el.shadow.y}px ${el.shadow.blur}px ${el.shadow.color}`,
    el.strokeWidth && el.strokeColor && `-webkit-text-stroke:${el.strokeWidth}px ${el.strokeColor}`,
    'white-space:pre-wrap',
    'word-break:break-word',
    'width:100%',
  ]
    .filter(Boolean)
    .join(';')
}

export function shadowFilter(shadow?: { x: number; y: number; blur: number; color: string }) {
  return shadow && `drop-shadow(${shadow.x}px ${shadow.y}px ${shadow.blur}px ${shadow.color})`
}
