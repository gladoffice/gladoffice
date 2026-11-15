// SPDX-License-Identifier: MIT
/** Types of website-qa-page.mjs, for its JSDoc (tsconfig.tools.json). */

/** a box in page px */
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** what `layoutOf` measures of one element of the exported page */
export interface ElementRecord extends Box {
  id: string | null
  type: string | null
  vis: boolean
  link: boolean
  pinned?: boolean
  why?: string
  inScroller?: boolean
  text?: string
  ink?: Box[]
  fontSize?: number
  weight?: number
  colour?: { hex: string | null; plain: boolean }
  inkShown?: number
  drawn?: number
  clippedBy?: string | null
  covered?: number
  coveredBy?: string | null
}

/** a canvas's 2D context (getContext('2d') on a canvas the code just made never returns null) */
export type Canvas2D = CanvasRenderingContext2D

/** a running animation whose effect is a KeyframeEffect (every CSS and Web Animations one) */
export type KeyAnimation = Animation & { effect: KeyframeEffect | null }
