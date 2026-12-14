// SPDX-License-Identifier: Apache-2.0
// A Brush, Eraser or Smudge stroke from the editor's brush (docs/spec/image-editor.md, Brush
// engine › Loading): made once the media its brush names (a bitmap tip, the paper) have
// loaded, so no stroke paints without them; a file that cannot load is said, and the stroke
// paints without it. Loaded with the long actions, as the engine (src/stroke.ts).
import type { TileEdit } from '../history'
import type { PaintOptions } from '../paint'
import type { Pixels } from '../pixels'
import { Stroke } from '../stroke'
import { strokeLook, strokeMediaIds, type BrushState, type StrokeLook } from './fields'
import { readyMedia, type PaperId } from './ids'
import { loadBrushMedia } from './media'

export function beginStroke(
  target: Pixels,
  edit: TileEdit,
  base: Omit<PaintOptions, keyof StrokeLook>,
  brush: BrushState,
  paper: PaperId,
  failed: () => void,
): Stroke | Promise<Stroke> {
  const make = () => new Stroke(target, edit, { ...base, ...strokeLook(brush, paper) })
  const missing = strokeMediaIds(brush, paper).filter((id) => !readyMedia.has(id))
  if (!missing.length) return make()
  // every file settles first: a paper that fails must not drop a tip that loads
  return Promise.allSettled(missing.map(loadBrushMedia)).then((all) => {
    if (all.some((r) => r.status === 'rejected')) failed()
    return make()
  })
}
