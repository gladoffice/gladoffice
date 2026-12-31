// SPDX-License-Identifier: Apache-2.0
/**
 * A/V sync of an exported video (docs/spec/video.md, 6, A/V sync): the sound events of a
 * video document, and where each event's own sound sits in an MP4's decoded mix. Production
 * tooling only, never part of the app.
 *
 *   node tools/av-sync.mjs <file.glad|template.json> [--json]   # the event table
 *   node tools/verify-mp4.mjs <file.mp4> --glad <file.glad> --sync   # the offsets per event
 *
 * An event is a sound effect on a step, a transition sound or a clip of the sfx lane at its
 * start on the video's clock (the export's own sound plan). It is found by its waveform: the
 * event's sounds, laid on a silent track as the export mixes them, matched against the mix by
 * normalised cross-correlation. An event whose sound cannot be read falls back to an onset.
 * The sound inside a clip (a shot from outside with its own sound track) is no event: it is
 * listed as not checked, never passed.
 */
import '../packages/templates/tools/lib/ts-imports.mjs'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const { planVideo } = await import('@gladoffice/artboard/export/video/plan')
const { planAudio } = await import('@gladoffice/artboard/export/video/audio-plan')
const { SFX_IDS, isSfxId, loadSfx, renderSfx } = await import('@gladoffice/music-core/sfx')
await loadSfx(SFX_IDS)
const { fft } = await import('@gladoffice/audio-core/fft')
const { probeMedia } = await import('@gladoffice/artboard/media/probe')
const { readGlad } = await import('@gladoffice/artboard/export/glad-package')
const { isGladPackage } = await import('@gladoffice/platform/zip-head')

/**
 * A video document from a file: a .glad package (docs/spec/editors/design.md, The .glad file)
 * or a template's JSON.
 * @param {string} path
 */
export async function readDocument(path) {
  const bytes = new Uint8Array(readFileSync(path))
  return isGladPackage(bytes) ? readGlad(bytes) : JSON.parse(new TextDecoder().decode(bytes))
}

/** events closer than this, ms, are one */
const MERGE_MS = 60
/** an event is looked for this far around its time, s */
const SEARCH_S = 0.25
/** the stretch of an event's own sound matched, s */
const MATCH_S = 1
/** a match counts from this score (its peak over the RMS of the correlation; chance is about 4) */
const MIN_SCORE = 6
/** the onset fallback: the energy window and the baseline before it, s */
const ENERGY_S = 0.005
const BASE_S = 0.04
/** the rate mixes are decoded and built-in sounds rendered at: the export's own */
export const SYNC_RATE = 48_000

/**
 * The onset of a sound near `at` seconds in mono samples, for an event whose sound is not
 * known: among the rises of a 5 ms energy over the 40 ms before it within `window` seconds
 * of `at` that reach a quarter of the largest one, the one nearest `at`, timed where its energy
 * first rises 3 dB over the baseline. Seconds, or undefined when nothing rises to twice the
 * energy before it.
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
  const start = Math.max(0, Math.round(((at - window) * rate - from) / hop))
  // the rises that at least double the energy before them (+3 dB), above a floor
  const strong = (k) => rise[k] > 1e-7 && rise[k] >= base[k]
  let largest = 0
  for (let k = start; k < rise.length; k++) if (strong(k)) largest = Math.max(largest, rise[k])
  if (!largest) return undefined
  // each rise's peak; the one nearest `at` among those of half the largest
  const centre = Math.round((at * rate - from) / hop)
  let pick = -1
  for (let k = start; k < rise.length; k++) {
    const peak =
      strong(k) && rise[k] >= 0.25 * largest && !(rise[k + 1] > rise[k]) && !(rise[k - 1] > rise[k])
    if (peak && (pick < 0 || Math.abs(k - centre) < Math.abs(pick - centre))) pick = k
  }
  let k = pick
  while (k > start && rise[k - 1] >= base[k - 1] && rise[k - 1] >= 0.1 * rise[pick]) k--
  return (from + k * hop) / rate
}

/**
 * The sound events of a video document (a .glad, or a template JSON holding one under `doc`):
 * [{ time, name, role, sounds }] in ms on the video's clock, `sounds` the planned sounds
 * merged into the event ({ src, start, offset, duration, volume, loop }).
 * @param {any} data
 */
export function soundEvents(data) {
  const doc = data.doc ?? data
  if (!Array.isArray(doc.pages)) throw new Error('the document has no pages')
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: 5000 })
  const all = planAudio(doc, plan)
    .filter(
      (s) =>
        s.role === 'effect' || s.role === 'transition' || (s.role === 'track' && s.lane === 'sfx'),
    )
    .map((s) => ({
      time: Math.round(s.start),
      name: s.name,
      role: s.role === 'track' ? 'sfx clip' : s.role,
      sounds: [
        {
          src: s.src,
          start: s.start,
          offset: s.offset,
          duration: s.duration,
          volume: s.volume,
          loop: s.loop,
        },
      ],
    }))
    .sort((a, b) => a.time - b.time)
  const events = []
  for (const e of all) {
    const last = events.at(-1)
    if (last && e.time - last.time < MERGE_MS) last.sounds.push(...e.sounds)
    else events.push(e)
  }
  return events
}

/**
 * The sound inside the video's clips (a video or audio element's own file, as a clip from
 * outside brings it): [{ time, name }] where each starts on the video's clock. Not sound
 * events: the sync check does not look inside a clip, so it says these are not checked.
 * A video clip whose file has no sound track is left out.
 * @param {any} data
 */
export async function clipSounds(data) {
  const doc = data.doc ?? data
  if (!Array.isArray(doc.pages)) throw new Error('the document has no pages')
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: 5000 })
  const out = []
  for (const s of planAudio(doc, plan)) {
    if (s.role !== 'media') continue
    if (s.quiet && !(await probeMedia(s.src))?.audio) continue
    out.push({ time: Math.round(s.start), name: s.name })
  }
  return out
}

/** what the sync check leaves out, as text: the clips whose own sound it does not measure */
export function notChecked(clips) {
  return clips.length
    ? `the sound inside ${clips.map((c) => `${c.name} (from ${(c.time / 1000).toFixed(3)} s)`).join(', ')}: not checked (only sound events are)`
    : ''
}

/** a sound's samples at SYNC_RATE: a built-in sound, or a data URL decoded by ffmpeg (cached) */
const read = new Map()
function soundOf(src) {
  if (!read.has(src)) {
    let samples
    if (isSfxId(src)) samples = renderSfx(src, SYNC_RATE)
    else if (/^data:[^,]*;base64,/.test(src)) {
      const r = spawnSync(
        'ffmpeg',
        ['-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', String(SYNC_RATE), '-f', 'f32le', '-'],
        { input: Buffer.from(src.slice(src.indexOf(',') + 1), 'base64'), maxBuffer: 1 << 30 },
      )
      const b = r.stdout
      if (r.status === 0 && b && b.length >= 4)
        samples = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))
    }
    read.set(src, samples)
  }
  return read.get(src)
}

/** a planned sound's span on the video's clock in samples at SYNC_RATE, [from, to) */
function spanOf(s) {
  const src = soundOf(s.src)
  const offset = Math.round((s.offset * SYNC_RATE) / 1000)
  const own =
    s.duration === undefined ? src.length - offset : Math.round((s.duration * SYNC_RATE) / 1000)
  const from = Math.round((s.start * SYNC_RATE) / 1000)
  return [from, from + Math.max(0, s.loop ? own : Math.min(own, src.length - offset))]
}

/**
 * Planned sounds laid on a silent track of `length` samples from sample `from` of the video,
 * at their volumes, trimmed, cut and looped as the export plays them.
 */
function laid(sounds, from, length) {
  const track = new Float32Array(Math.max(0, length))
  for (const s of sounds) {
    const src = soundOf(s.src)
    const offset = Math.round((s.offset * SYNC_RATE) / 1000)
    const [a, b] = spanOf(s)
    for (let i = Math.max(a, from); i < Math.min(b, from + length); i++) {
      const k = offset + i - a
      track[i - from] += s.volume * src[s.loop ? k % src.length : k]
    }
  }
  return track
}

/**
 * Where `template` sits in `mix` near sample `at`, within ±`reach` samples: the peak of
 * their cross-correlation, half whitened (each frequency weighted by the inverse square root
 * of its cross power, so that a sustained tone the music shares counts less than the sound's
 * own attacks). { lag, score }, the score the peak over the correlation's RMS across the lags:
 * about 4 where the sound is not there (the largest of that many chance values).
 * @param {Float32Array} mix
 * @param {Float32Array} template
 * @param {number} at
 * @param {number} reach
 */
function bestMatch(mix, template, at, reach) {
  const n = template.length
  let size = 1
  while (size < 2 * (n + reach)) size <<= 1
  const sr = new Float64Array(size)
  const si = new Float64Array(size)
  const tr = new Float64Array(size)
  const ti = new Float64Array(size)
  for (let i = 0; i < n + 2 * reach; i++) sr[i] = mix[at - reach + i] ?? 0
  tr.set(template)
  fft(sr, si)
  fft(tr, ti)
  // the cross spectrum S · conj(T), half whitened
  for (let k = 0; k < size; k++) {
    const re = sr[k] * tr[k] + si[k] * ti[k]
    const im = si[k] * tr[k] - sr[k] * ti[k]
    const w = 1 / Math.sqrt(Math.hypot(re, im) + 1e-12)
    sr[k] = re * w
    si[k] = im * w
  }
  fft(sr, si, true)
  let peak = 0
  let lag = 0
  let power = 0
  for (let l = 0; l <= 2 * reach; l++) {
    power += sr[l] * sr[l]
    if (sr[l] > peak) {
      peak = sr[l]
      lag = l - reach
    }
  }
  const rms = Math.sqrt(power / (2 * reach + 1))
  return { lag, score: rms > 0 ? peak / rms : 0 }
}

/**
 * Each event's offset in a mono mix at `rate` (SYNC_RATE), ms, and how it was measured:
 * by its own waveform, or by the onset nearest it when its sound cannot be read (or the
 * event has none). Passed within one frame at `fps`; an event not found has no offset.
 * @param {{ time: number, name: string, sounds?: any[] }[]} events
 * @param {Float32Array} samples
 * @param {number} rate
 * @param {number} fps
 */
export function syncOffsets(events, samples, rate, fps) {
  const frame = 1000 / fps
  const reach = Math.round(SEARCH_S * rate)
  // the sounds that can be read: their waveforms are what is looked for
  const all = events.flatMap((e) => e.sounds ?? []).filter((s) => soundOf(s.src)?.length)
  return events.map((e) => {
    const at = Math.round((e.time * rate) / 1000)
    const own = rate === SYNC_RATE ? all.filter((s) => e.sounds?.includes(s)) : []
    let offset
    let score
    if (own.length) {
      // the same sound playing within twice the search of it is matched with it, so that
      // the event cannot be taken for its twin (a train of pops one search apart included);
      // other sounds are left out, so that a neighbour moved on its own does not move it
      const twins = all.filter((s) => {
        if (own.includes(s) || !own.some((o) => o.src === s.src)) return false
        const [a, b] = spanOf(s)
        return a < at + Math.round(MATCH_S * rate) + reach && b > at - 2 * reach
      })
      const spans = twins.map(spanOf)
      const from = Math.max(at - 2 * reach, Math.min(at, ...spans.map(([a]) => a)))
      const end = Math.min(
        at + Math.round(MATCH_S * rate) + reach,
        Math.max(at + Math.round(MATCH_S * rate), ...spans.map(([, b]) => b)),
      )
      const match = bestMatch(samples, laid([...own, ...twins], from, end - from), from, reach)
      score = Math.round(match.score * 10) / 10
      if (match.score >= MIN_SCORE) offset = Math.round((match.lag * 1000) / rate)
    } else {
      const onset = onsetNear(samples, rate, e.time / 1000)
      if (onset !== undefined) offset = Math.round(onset * 1000 - e.time)
    }
    const { sounds: _sounds, ...rest } = e
    return {
      ...rest,
      method: own.length ? 'waveform' : 'onset',
      ...(score === undefined ? {} : { score }),
      offset,
      ok: offset !== undefined && Math.abs(offset) <= frame + 0.5,
    }
  })
}

/**
 * Events from a plain list made elsewhere: [{ t: seconds, name }] or [{ time: ms, name }],
 * with no sounds (found by their onsets).
 * @param {any[]} list
 */
export function listedEvents(list) {
  if (!Array.isArray(list)) throw new Error('the event list is not an array')
  return list
    .map((e, k) => ({
      time: Math.round(e.time ?? e.t * 1000),
      name: String(e.name ?? `event ${k + 1}`),
      role: 'listed',
    }))
    .sort((a, b) => a.time - b.time)
}

/** the event table as text */
export function formatEvents(events) {
  return events
    .map(
      (e) =>
        `${(e.time / 1000).toFixed(3)} s  ${e.role}  ${e.name}${e.sounds?.length > 1 ? ` (+${e.sounds.length - 1} at once)` : ''}`,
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
  const data = await readDocument(file)
  const events = soundEvents(data)
  const clips = await clipSounds(data)
  const short = (src) => (src.startsWith('data:') ? `${src.slice(0, src.indexOf(','))},…` : src)
  console.log(
    args.includes('--json')
      ? JSON.stringify(
          {
            events: events.map((e) => ({
              ...e,
              sounds: e.sounds.map((s) => ({ ...s, src: short(s.src) })),
            })),
            notChecked: clips,
          },
          null,
          2,
        )
      : [formatEvents(events) || 'no sound events', notChecked(clips)].filter(Boolean).join('\n'),
  )
}
