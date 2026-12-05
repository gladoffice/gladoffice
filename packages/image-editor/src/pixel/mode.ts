// SPDX-License-Identifier: Apache-2.0
// Pixel art mode in the editor (docs/spec/image-editor.md, Pixel art): turning it on and off
// (the tools' pixel options, the Pencil as the Brush group's tool), turned on by itself for a
// small opened picture and remembered off for the session, and the pixel grid. Loaded when the
// mode first turns on, the Pencil or a pixel option is first chosen; never in the first open.
import { draw, pixelArt } from '../editor/canvas'
import { choose } from '../editor/commands'
import type { EditorState } from '../editor/state.svelte'
import { lateText } from '../late/strings.svelte'
import type { PictureDoc } from '../doc'
import type { View } from '../view'
import * as api from './mode'

export { PixelStroke } from './stroke'

/** the largest side of a picture that opens in pixel art mode by itself */
const AUTO_SIDE = 256
/** the zoom from which the grid shows: 800 % */
const GRID_ZOOM = 8

/** the pictures whose mode the person turned off, for the page's life */
const turnedOff = new Set<string>()
/** each opened picture's key: its name or address and the size it opened at (a later resize keeps it) */
const keys = new WeakMap<PictureDoc, string>()
function keyOf(doc: PictureDoc): string | undefined {
  // a picture without a name (a Blob in the Edit image modal) is not remembered
  if (!doc.openedAs) return undefined
  if (!keys.has(doc)) keys.set(doc, `${doc.openedAs}|${doc.width}x${doc.height}`)
  return keys.get(doc)
}

/**
 * the picture's mode set, and the editor with it: the tools' pixel options, the Pencil, the
 * grid; resolves when the tool it chose has loaded
 */
export function setPixelArt(ed: EditorState, on: boolean): Promise<void> {
  ed.doc.pixelArt = on
  if (ed.pixel.on === on) return Promise.resolve()
  Object.assign(ed.pixel, { on, antiAlias: !on, snap: on, eraser: on })
  for (const handler of ed.handlers.values()) handler.pixelArt?.(on)
  let chosen = Promise.resolve()
  // the Pencil is the Brush group's tool while the mode is on
  if (ed.toolDefs.has('pencil')) {
    const [from, to] = on ? (['brush', 'pencil'] as const) : (['pencil', 'brush'] as const)
    if ((ed.lastUsed.brush ?? 'brush') === from) ed.lastUsed.brush = to
    if (ed.tool === from) chosen = choose(ed, to)
  }
  draw(ed)
  return chosen
}

/** Image › Pixel art: the mode turned over; turning it off is remembered for an opened picture */
export function toggle(ed: EditorState): void {
  const key = keyOf(ed.doc)
  const on = !ed.doc.pixelArt
  void setPixelArt(ed, on)
  if (key === undefined) return
  if (on) turnedOff.delete(key)
  else turnedOff.add(key)
}

/**
 * a picture just opened: small enough, and not turned off before, it opens in the mode with a
 * notice; resolves when the Pencil has loaded
 */
export async function opened(ed: EditorState): Promise<void> {
  const { doc } = ed
  if (doc.openedAs === undefined || doc.width > AUTO_SIDE || doc.height > AUTO_SIDE) return
  const key = keyOf(doc)
  if (key !== undefined && turnedOff.has(key)) return
  // an opening notice already showing (a damaged file) keeps the notice line
  if (!ed.notice) ed.notice = ed.noticeClose = lateText(ed.code, 'pixelArtOn')
  await setPixelArt(ed, true)
}

/**
 * the screen positions (viewport px) of the pixel edges of a `width` × `height` picture under
 * `view` that fall inside a `vw` × `vh` viewport, or null below the grid's zoom
 */
export function gridLines(
  view: View,
  width: number,
  height: number,
  vw: number,
  vh: number,
): { x: number[]; y: number[] } | null {
  if (view.zoom < GRID_ZOOM) return null
  const edges = (origin: number, n: number, size: number) => {
    const out: number[] = []
    const first = Math.max(0, Math.ceil(-origin / view.zoom))
    for (let k = first; k <= n; k++) {
      const at = origin + k * view.zoom
      if (at > size) break
      out.push(at)
    }
    return out
  }
  return { x: edges(view.x, width, vw), y: edges(view.y, height, vh) }
}

/** the pixel grid over the picture, one screen pixel wide, in the theme's `--pixel-grid` */
export function drawGrid(ed: EditorState, c: CanvasRenderingContext2D): void {
  const lines = gridLines(ed.view, ed.doc.width, ed.doc.height, ed.vw, ed.vh)
  if (!lines || !ed.canvas) return
  const { x, y, zoom } = ed.view
  const thin = 1 / (window.devicePixelRatio || 1)
  const top = Math.max(0, y)
  const bottom = Math.min(ed.vh, y + ed.doc.height * zoom)
  const left = Math.max(0, x)
  const right = Math.min(ed.vw, x + ed.doc.width * zoom)
  c.save()
  c.fillStyle = getComputedStyle(ed.canvas).getPropertyValue('--pixel-grid').trim() || 'transparent'
  for (const at of lines.x) c.fillRect(at, top, thin, bottom - top)
  for (const at of lines.y) c.fillRect(left, at, right - left, thin)
  c.restore()
}

// the editor's first-open code reaches this module through its holder once it is loaded
pixelArt.code = api
