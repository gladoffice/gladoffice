// SPDX-License-Identifier: Apache-2.0
import type { HumTarget } from '@gladoffice/music-core/hum'
import type { MusicController } from '../controller.svelte'

/** Where a take goes, and which track that was: its serial, not only its reusable id. */
export interface PressedTarget extends HumTarget {
  serial: number | undefined
}

/**
 * Where a Record melody take goes (docs/spec/music/hum.md, Insert): the selected note's bar,
 * else the form's first section's first bar, in the staff's track. Taken when the button is
 * pressed, so nothing done while the dialog loads moves it.
 */
export function humTargetAt(at: MusicController): PressedTarget {
  const focus = at.selection?.focus
  return {
    section: focus?.section ?? at.doc.form[0] ?? at.doc.sections[0]!.id,
    bar: focus?.bar ?? 1,
    track: at.track,
    serial: at.trackSerial(at.track),
  }
}

/** The pressed track is gone, or a new track has taken its id since. */
export const trackReplaced = (at: MusicController, target: PressedTarget): boolean =>
  at.trackSerial(target.track) !== target.serial
