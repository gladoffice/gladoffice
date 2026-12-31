// SPDX-License-Identifier: Apache-2.0
import type { AudioController } from './controller.svelte'

/** Undo or Redo, and on from the same second as after a pause (ai.md, Hear an AI edit) */
export function switchSide(controller: AudioController, step: 'undo' | 'redo'): void {
  const { pending, player, previewing, playing, paused, playhead } = controller
  const plays = !previewing && (playing || !!pending)
  const at = pending?.from ?? (plays ? player.position() : playhead)
  controller[step]()
  controller.seekTo(at)
  controller.paused = (plays || paused) && at < controller.doc.length
  if (plays && controller.paused) void controller.play()
}
