// SPDX-License-Identifier: Apache-2.0
/**
 * Places the sound ops' sounds (docs/spec/sound-effects.md, Placed and synthesized sounds):
 * loaded with the first batch that has an `insertSound` or `insertSynth`, so the editor's
 * first open carries none of it. The sound is made (a built-in rendered, or a recipe
 * synthesized), varied, measured, panned and given its reverb, then inserted or overlaid.
 */
import { didYouMean, OpError } from '@gladoffice/platform/op-catalog'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { peakFrame } from '@gladoffice/music-core/sfx-measure'
import type { AudioDoc, Channels } from './model'
import type { AudioOp, AudioOpModules, AudioSelection } from './ops'
import { resample } from './resample'
import { panned, seedOf, TAIL_SECONDS, variation, withReverb } from './sound-shape'

/** what a sound op reads and changes of the batch's state (`./ops` State) */
interface SoundState {
  doc: AudioDoc
  selection: AudioSelection
  range: AudioSelection
  modules: AudioOpModules
}

/** the batch's helpers a sound op uses (`./ops`) */
interface SoundHelpers {
  trackOf(op: AudioOp): string
  nameOf(id: string): string
  usageOf(op: AudioOp): string
}

const seconds = (frames: number, rate: number) => Math.round((frames / rate) * 1000) / 1000
const signed = (x: number, digits: number) => `${x >= 0 ? '+' : ''}${x.toFixed(digits)}`

function scaled(x: Float32Array, db: number): Float32Array {
  if (db === 0) return x
  const g = 10 ** (db / 20)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * g
  return x
}

/** the op's sound, mono, at the document's rate, varied: a fresh buffer the document owns */
function made(
  state: SoundState,
  op: AudioOp,
  h: SoundHelpers,
  seed: number,
  cents: number,
): { mono: Float32Array; label: string; note?: string; whole?: Channels } {
  const rate = state.doc.sampleRate
  const ratio = 2 ** (cents / 1200)
  if (op.op === 'insertSynth') {
    const synth = state.modules.synth
    if (!synth) throw new OpError('insertSynth is not loaded', 'op_rejected')
    const recipe = op.recipe as string
    try {
      const mono = synth.renderSynth(
        recipe,
        (op.params ?? {}) as Record<string, unknown>,
        rate,
        seed,
        ratio,
      )
      return { mono, label: recipe }
    } catch (err) {
      if (err instanceof OpError) err.extra.usage ??= h.usageOf(op)
      throw err
    }
  }
  if (op.document) {
    const document = state.modules.gladsound?.documentOf(op.document)
    if (!document) throw new OpError('document is not loaded', 'op_rejected')
    const whole = document.channels(rate)
    const mono = ratio === 1 ? whole[0]!.slice() : resample(whole, rate * ratio, rate)[0]!
    return { mono, label: document.name, note: document.note, whole }
  }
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
  const rendered = sfx.renderSfx(id, rate)
  // a copy: the synthesizer keeps its render, and the document owns its samples; a pitch
  // change plays it faster or slower (resampled by the ratio)
  const mono = ratio === 1 ? rendered.slice() : resample([rendered], rate * ratio, rate)[0]!
  return { mono, label: sfx.sfxInfo(id).label }
}

/** applies one sound op; its record */
export function applySoundOp(state: SoundState, op: AudioOp, h: SoundHelpers): string {
  const { doc } = state
  const rate = doc.sampleRate
  const notes: string[] = []
  const seed = seedOf(op)
  const vary = variation((op.vary as number | undefined) ?? 0, seed)
  if (op.vary)
    notes.push(
      `vary ${signed(vary.db, 2)} dB, ${signed(vary.cents, 1)} cents, pan ${signed(vary.pan, 3)} (seed ${seed})`,
    )
  const { mono, label, note = '', whole } = made(state, op, h, seed, vary.cents)
  const gainDb = (op.gainDb as number | undefined) ?? (op.op === 'insertSynth' ? -6 : 0)
  scaled(mono, gainDb + vary.db)

  // where it starts: `at` (default: the cursor on the track) less the aligned point
  const target = doc.tracks.length ? h.trackOf(op) : undefined
  const at =
    op.at !== undefined
      ? Math.round((op.at as number) * rate)
      : target !== undefined && state.range.track === target
        ? state.range.start
        : 0
  // the channels: mono heard on every channel, panned, with its reverb
  const pan = Math.max(-1, Math.min(1, ((op.pan as number | undefined) ?? 0) + vary.pan))
  let channels: Channels = [mono]
  if (pan !== 0 && doc.channelCount === 2) channels = panned(mono, pan)
  else if (op.pan)
    notes.push(
      `pan ignored: the document has ${doc.channelCount} channel${doc.channelCount === 1 ? '' : 's'}`,
    )
  const send = (op.reverbSend as number | undefined) ?? 0
  if (send > 0) {
    const reverb = state.modules.reverb
    if (!reverb) throw new OpError('reverbSend is not loaded', 'op_rejected')
    channels = withReverb(channels, mono, doc.channelCount, rate, send, reverb)
    notes.push(`reverb send ${send} (+${TAIL_SECONDS} s tail)`)
  }

  // unchanged, the clip plays the document itself, which stays editable
  const kept = whole && gainDb === 0 && !op.vary && channels.length === 1 && send === 0
  if (kept) channels = whole
  else if (op.document)
    notes.push(
      'its layers cannot be edited here: gainDb, vary, pan and reverbSend make new samples (setTrack sets a level and a pan)',
    )

  // the peak as heard: the dry sound with its reverb (a reverb tail can move a swell's peak later)
  const align = (op.align as string | undefined) ?? 'onset'
  const offset =
    align === 'peak'
      ? peakFrame(send > 0 ? monoSum(channels) : mono, rate)
      : align === 'end'
        ? mono.length
        : 0
  if (align !== 'onset')
    notes.push(`its ${align} (${seconds(offset, rate)} s in) on ${seconds(at, rate)} s`)

  let start = at - offset
  if (start < 0) {
    notes.push(`the first ${seconds(-start, rate)} s before 0 dropped`)
    channels = channels.map((c) => c.subarray(Math.min(c.length, -start)))
    start = 0
  }
  const length = channels[0]!.length
  const mode = (op.mode as string | undefined) ?? (op.op === 'insertSynth' ? 'overlay' : 'insert')
  let track: string
  if (target === undefined) {
    const name = (op.name as string | undefined) ?? label
    track = doc.addTrack(
      name,
      length ? [{ source: channels, offset: 0, length, at: start }] : [],
    ).id
  } else {
    track = target
    if (mode === 'insert') doc.insert(track, start, channels)
    else doc.overlay(track, start, channels)
  }
  state.selection = { track, start, end: start + length }
  const what =
    op.op === 'insertSynth'
      ? `${label} sound`
      : op.document
        ? `${label} (.gladsound)`
        : String(op.sound)
  const verb = target === undefined ? 'placed' : mode === 'insert' ? 'inserted' : 'overlaid'
  const head = `${verb} ${what} (${seconds(length, rate)} s) at ${seconds(start, rate)} s of ${h.nameOf(track)}${note}`
  return notes.length ? `${head}; ${notes.join('; ')}` : head
}

/** the channels' mean, for measuring the peak of a panned clip with its reverb */
function monoSum(channels: Channels): Float32Array {
  const out = new Float32Array(channels[0]?.length ?? 0)
  for (const c of channels) for (let i = 0; i < c.length; i++) out[i]! += c[i]! / channels.length
  return out
}
