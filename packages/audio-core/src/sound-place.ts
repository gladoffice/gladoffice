// SPDX-License-Identifier: Apache-2.0
/**
 * Places the sound ops' sounds (docs/spec/sound-effects.md, Placed and synthesized sounds):
 * loaded with the first batch that has an `insertSound` or `insertSynth`, so the editor's
 * first open carries none of it.
 */
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import type { AudioDoc } from './model'
import type { AudioOp, AudioOpModules, AudioSelection } from './ops'

/** what a sound op reads and changes of the batch's state (`./ops` State) */
export interface SoundState {
  doc: AudioDoc
  selection: AudioSelection
  range: AudioSelection
  modules: AudioOpModules
}

/** the batch's helpers a sound op uses (`./ops`) */
export interface SoundHelpers {
  trackOf(op: AudioOp): string
  nameOf(id: string): string
  usageOf(op: AudioOp): string
  /** a mono sound as a clip at `at` (default: the cursor), what follows moving later */
  insertMono(op: AudioOp, mono: Float32Array, fallback: string): string
}

const seconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000) / 1000

/** applies one sound op; its record */
export function applySoundOp(state: SoundState, op: AudioOp, h: SoundHelpers): string {
  const { doc } = state
  const rate = doc.sampleRate
  if (op.op === 'insertSound') {
    const sfx = state.modules.sfx
    if (!sfx) throw new OpError('insertSound is not loaded', 'op_rejected')
    const id = op.sound as SfxId
    if (!sfx.SFX_IDS.includes(id)) {
      const guess = didYouMean(id, [...sfx.SFX_IDS])
      throw new OpError(
        `sound: no "${id}"${guess ? ` (did you mean "${guess}"?)` : ''}; one of ${sfx.SFX_IDS.join(', ')}`,
        'op_rejected',
        { ...(guess ? { did_you_mean: guess } : {}), usage: h.usageOf(op) },
      )
    }
    // a copy: the synthesizer keeps its render, and the document owns its samples
    const target = h.insertMono(op, sfx.renderSfx(id, rate).slice(), sfx.sfxInfo(id).label)
    return `inserted ${id} (${seconds(state.selection.end - state.selection.start, rate)} s) at ${seconds(state.selection.start, rate)} s of ${h.nameOf(target)}`
  }
  throw new OpError(`${op.op} is not available yet`, 'op_rejected', { usage: h.usageOf(op) })
}
