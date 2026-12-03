// SPDX-License-Identifier: Apache-2.0
import type { MusicController } from '../controller.svelte'

/** Where a take goes, and which track that was: its serial, not only its reusable id. */
export type PressedTarget = ReturnType<MusicController['recordTarget']>

/** The pressed track is gone, or a new track has taken its id since. */
export const trackReplaced = (at: MusicController, target: PressedTarget): boolean =>
  at.trackSerial(target.track) !== target.serial
