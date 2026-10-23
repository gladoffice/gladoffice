// SPDX-License-Identifier: Apache-2.0
/**
 * Instruments resynthesized from analysed recordings (docs/spec/music.md, Realism): their
 * models are data files loaded on demand (src/synth/spectral/).
 */
import type { Voice } from './voice'

export const SPECTRAL = {} satisfies Record<string, Voice>
