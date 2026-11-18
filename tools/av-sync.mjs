// SPDX-License-Identifier: Apache-2.0
/**
 * A/V sync of an exported video (docs/spec/video.md, 6, A/V sync): the sound events of a
 * video document, and where their onsets fall in an MP4's decoded mix. Production tooling
 * only, never part of the app.
 *
 *   node tools/av-sync.mjs <file.glad|template.json> [--json]   # the event table
 *   node tools/verify-mp4.mjs <file.mp4> --glad <file.glad> --sync   # the offsets per event
 *
 * An event is a sound effect on a step, a transition sound or a clip of the sfx lane, at the
 * moment its sound starts to be heard: its start on the video's clock (the export's own sound
 * plan) plus a built-in sound's own onset. Events closer than 60 ms are one; a built-in sound
 * that swells in without an onset is listed, not timed.
 */
import '../packages/templates/tools/lib/ts-imports.mjs'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const { planVideo } = await import('@gladoffice/artboard/export/video/plan')
const { planAudio } = await import('@gladoffice/artboard/export/video/audio-plan')
const { isSfxId, renderSfx } = await import('@gladoffice/music-core/sfx')

/** events closer than this, ms, are one */
const MERGE_MS = 60
/** an onset is looked for this far around its event, s (less where events are closer) */
const SEARCH_S = 0.25
/** the energy window and the baseline before it, s */
const ENERGY_S = 0.005
const BASE_S = 0.04
/** the rate onsets are measured at */
export const SYNC_RATE = 48_000

/**
 * The onset of a sound near `at` seconds in mono samples: where a 5 ms energy first rises
 * halfway over the 40 ms before it, towards its largest rise within `window` seconds of
 * `at`. Seconds, or undefined when nothing rises to twice the energy before it.
 * @param {Float32Array} samples
 * @param {number} rate
 * @param {number} at
 * @param {number} [window]
 */
export function onsetNear(samples, rate, at, window = SEARCH_S) {
  const hop = Math.max(1, Math.round(rate / 1000))
  const half = Math.round((ENERGY_S * rate) / 2)
  const from = Math.max(0, Math.round((at - window - BASE_S) * rate))
  const to = Math.min(samples.length, Math.round((at + window) * rate))
  // energy per hop, centred, from the samples' squares
  const energy = []
  for (let c = from; c < to; c += hop) {
    let sum = 0
    let n = 0
    for (let i = Math.max(0, c - half); i < Math.min(samples.length, c + half); i++) {
      sum += samples[i] * samples[i]
      n++
    }
    energy.push(n ? sum / n : 0)
  }
  const back = Math.round((BASE_S * rate) / hop)
  const gapHops = Math.round((ENERGY_S * rate) / hop)
  const base = energy.map((_, k) => {
    const a = Math.max(0, k - back)
    const b = Math.max(a + 1, k - gapHops)
    let sum = 0
    for (let j = a; j < b; j++) sum += energy[j] ?? 0
    return sum / (b - a)
  })
  const rise = energy.map((e, k) => e - base[k])
  const start = Math.round(((at - window) * rate - from) / hop)
  let peak = Math.max(0, start)
  for (let k = Math.max(0, start); k < rise.length; k++) if (rise[k] > rise[peak]) peak = k
  // an onset at least doubles the energy before it (+3 dB), above a floor
  if (!(rise[peak] > 1e-7) || rise[peak] < base[peak]) return undefined
  let k = peak
  while (k > Math.max(0, start) && rise[k - 1] >= 0.5 * rise[peak]) k--
  return (from + k * hop) / rate
}

/** a built-in sound's own onset after its start, ms; undefined for a slow rise (cached) */
const leads = new Map()
function leadOf(id) {
  if (!leads.has(id)) {
    const sound = renderSfx(id, SYNC_RATE)
    const pad = Math.round(0.1 * SYNC_RATE)
    const padded = new Float32Array(pad + sound.length)
    padded.set(sound, pad)
    const onset = onsetNear(padded, SYNC_RATE, 0.1)
    leads.set(id, onset === undefined ? undefined : Math.max(0, (onset - 0.1) * 1000))
  }
  return leads.get(id)
}

/**
 * The sound events of a video document (a .glad, or a template JSON holding one under `doc`):
 * [{ time, start, name, role }] in ms on the video's clock, `time` when the sound is heard.
 * @param {any} data
 */
export function soundEvents(data) {
  const doc = data.doc ?? data
  if (!Array.isArray(doc.pages)) throw new Error('the document has no pages')
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: 5000 })
  const events = planAudio(doc, plan)
    .filter(
      (s) =>
        s.role === 'effect' || s.role === 'transition' || (s.role === 'track' && s.lane === 'sfx'),
    )
    .map((s) => {
      const own = isSfxId(s.src) ? leadOf(s.src) : 0
      const lead = own === undefined ? 0 : Math.max(0, own - s.offset)
      return {
        time: Math.round(s.start + lead),
        start: Math.round(s.start),
        name: s.name,
        role: s.role === 'track' ? 'sfx clip' : s.role,
        // a sound that swells in (a whoosh, a riser) has no onset to time
        timed: own !== undefined,
      }
    })
    .sort((a, b) => a.time - b.time)
  return events.filter((e, k) => k === 0 || e.time - events[k - 1].time >= MERGE_MS)
}

/**
 * Each event's onset in mono samples and its offset from the event, ms; passed within one
 * frame at `fps`.
 * @param {{ time: number, name: string, timed?: boolean }[]} events
 * @param {Float32Array} samples
 * @param {number} rate
 * @param {number} fps
 */
export function syncOffsets(events, samples, rate, fps) {
  const frame = 1000 / fps
  return events.map((e, k) => {
    if (e.timed === false) return { ...e, offset: undefined, ok: true }
    const gaps = [events[k - 1], events[k + 1]]
      .filter(Boolean)
      .map((n) => Math.abs(n.time - e.time) / 2000)
    const onset = onsetNear(samples, rate, e.time / 1000, Math.min(SEARCH_S, ...gaps))
    const offset = onset === undefined ? undefined : Math.round(onset * 1000 - e.time)
    return { ...e, offset, ok: offset !== undefined && Math.abs(offset) <= frame + 0.5 }
  })
}

/** the event table as text */
export function formatEvents(events) {
  return events
    .map(
      (e) =>
        `${(e.time / 1000).toFixed(3)} s  ${e.role}  ${e.name}${e.time !== e.start ? ` (starts ${(e.start / 1000).toFixed(3)} s)` : ''}${e.timed ? '' : ', not timed'}`,
    )
    .join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const [file] = args.filter((a) => !a.startsWith('--'))
  if (!file) {
    console.error('usage: node tools/av-sync.mjs <file.glad|template.json> [--json]')
    process.exit(2)
  }
  const events = soundEvents(JSON.parse(readFileSync(file, 'utf8')))
  console.log(
    args.includes('--json')
      ? JSON.stringify(events, null, 2)
      : formatEvents(events) || 'no sound events',
  )
}
