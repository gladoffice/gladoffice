// SPDX-License-Identifier: Apache-2.0
/**
 * The built-in sounds' ids (docs/spec/sound-effects.md, Loading): all an editor needs at its
 * first open. A sound's name, tags, length and author are in the list (`list.ts`), its recipe
 * in its group (`index.ts`, `loadSfx`); both load on use.
 */
import { SFX_GROUPS } from './groups'

export type SfxId = (typeof SFX_GROUPS)[keyof typeof SFX_GROUPS][number]

export const SFX_IDS: readonly SfxId[] = Object.values(SFX_GROUPS).flat()

/** the sounds the short menus offer; the sound library has them all */
export const COMMON_SFX: readonly SfxId[] = SFX_GROUPS.first

const KNOWN = new Set<unknown>(SFX_IDS)
export const isSfxId = (v: unknown): v is SfxId => KNOWN.has(v)

/** the sample rate of the WAV files written into documents (PowerPoint's own sounds' rate) */
export const SFX_FILE_RATE = 22_050
