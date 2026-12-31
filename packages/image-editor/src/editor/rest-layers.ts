// SPDX-License-Identifier: Apache-2.0
// Puts the layers nobody works on to rest (src/rest.ts; docs/spec/image-editor.md, Beyond 8 bits
// and 50 megapixels › Layers at rest), one at a time while the editor is idle.
import { resting, type Pixels } from '../pixels'
import { rest } from '../rest'
import { editing } from './commands'
import type { EditorState } from './state.svelte'

/** layers looked at and too full to rest, until they are worked on again */
const full = new WeakSet<Pixels>()

/** whether something may hold a layer's array to write into: a gesture, a pending operation, a dialog, a job */
const working = (ed: EditorState) =>
  ed.busy ||
  ed.queue.running ||
  ed.pressing ||
  !!(ed.stroke ?? ed.moving ?? ed.live ?? ed.dialog ?? ed.mode ?? ed.text ?? ed.patchDrag) ||
  editing(ed)

/** one layer more to rest; when to look again, in ms, or null when all that can do */
export function restOne(ed: EditorState): number | null {
  const { doc } = ed
  if (working(ed)) return 2000
  const used = doc.several ?? [doc.layers[doc.active]!]
  for (const l of used) full.delete(l.pixels)
  for (const l of doc.layers) {
    if (l.kind || used.includes(l) || full.has(l.pixels) || resting.has(l.pixels)) continue
    if (rest(l.pixels)) return 50
    full.add(l.pixels)
  }
  return null
}

export function restLayers(ed: EditorState): void {
  if (ed.lifetime.signal.aborted) return
  const wait = restOne(ed)
  if (wait !== null) ed.resting = setTimeout(() => restLayers(ed), wait)
}
