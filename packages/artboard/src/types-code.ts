// SPDX-License-Identifier: Apache-2.0
// The code element (types.ts re-exports it; docs/spec/code-layer.md, 1).
import type { ElementBase } from './types'

/**
 * a code element: its own script draws on a canvas in a sandboxed frame on the content
 * origin, at the moments the host asks for (docs/spec/code-layer.md)
 */
export interface CodeElement extends ElementBase {
  type: 'code'
  /** the script: `data:text/javascript;base64,…` in memory, `media/<16 hex>.js` in a package */
  src: string
  /** `canvas2d` or `webgl2` (code/model.ts CODE_RUNTIMES); another name is kept, never run */
  runtime: string
  /** the author's own JSON values, which the script reads as `glad.params` */
  params?: Record<string, unknown>
  /** the script follows the seek contract; GladOffice writes it, and one without is never run */
  seek?: true
  /** seconds on the page clock the poster shows and the editing canvas rests on; absent 0 */
  posterTime?: number
  /** what the poster was drawn from (code/poster.ts posterKey); another: the poster is stale */
  posterOf?: string
}
