// SPDX-License-Identifier: Apache-2.0
// The messages between the app and a code element's frame (docs/spec/code-layer.md, 3): the
// one list both ends import. Plain data only: numbers, strings, the params' JSON, a bitmap.

/** the runtimes this version runs */
export const CODE_RUNTIMES = ['canvas2d', 'webgl2'] as const
export type CodeRuntime = (typeof CODE_RUNTIMES)[number]

export const isCodeRuntime = (name: unknown): name is CodeRuntime =>
  (CODE_RUNTIMES as readonly unknown[]).includes(name)

/** what the host knows beside the moment: a website's scroll, a fly-through's position (D) */
export interface CodeInfo {
  /** the page's scroll progress, 0 to 1 */
  scroll?: number
  /** a fly-through's position on its path, 0 to 1 */
  flight?: number
}

export interface CodePointer {
  type: 'down' | 'move' | 'up' | 'leave'
  /** in the element's px */
  x: number
  y: number
}

/** the first window message, with the port: the script and the box it draws in */
export interface CodeInit {
  script: string
  runtime: CodeRuntime
  params: Record<string, unknown>
  seed: number
  width: number
  height: number
  pixelRatio: number
}

export type HostMessage =
  | { op: 'render'; id: number; t: number; info?: CodeInfo }
  | { op: 'capture'; id: number; t: number; info?: CodeInfo }
  | { op: 'resize'; width: number; height: number; pixelRatio: number }
  | ({ op: 'pointer' } & CodePointer)

export type PageMessage =
  | { op: 'ready' }
  | { op: 'rendered'; id: number }
  | { op: 'captured'; id: number; bitmap: ImageBitmap }
  | { op: 'error'; id?: number; message: string }

/** the most device pixels a side of a code element's canvas */
export const MAX_CANVAS_SIDE = 4096
