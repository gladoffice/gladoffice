// SPDX-License-Identifier: Apache-2.0
/**
 * The signal checks of an exported MP4 (docs/spec/video.md, 6, MP4 delivery check): loudness,
 * true peak, clipping, long silences and the audio's length; black and frozen stretches. By
 * ffmpeg filters (ebur128, silencedetect, blackdetect, freezedetect) and the decoded samples;
 * production tooling only, never part of the app.
 */
import { spawnSync } from 'node:child_process'

/** a tool's output as text, or its error */
export function run(cmd, args) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.error) throw r.error
  return { code: r.status ?? 1, out: r.stdout ?? '', err: (r.stderr ?? '').trim() }
}

/** whether ffprobe and ffmpeg are on PATH */
export function hasFfmpeg() {
  try {
    return run('ffprobe', ['-version']).code === 0 && run('ffmpeg', ['-version']).code === 0
  } catch {
    return false
  }
}

/** integrated loudness, LUFS: the platforms' window */
export const LOUDNESS = { min: -16, max: -14 }
/** true peak at most this, dBTP */
export const TRUE_PEAK_MAX = -1
/** a sample at or over this is at full scale; this many in a row is clipping */
const FULL_SCALE = 0.999
const CLIP_RUN = 3
/** silence is quieter than this */
const SILENCE_DB = -50
/** a black stretch lasts at least this, s */
const BLACK_MIN = 0.5
/** a frozen frame differs from the last by less than this */
const FREEZE_DB = -60

/** `key: value` pairs of an ffmpeg log line, numbers where they parse */
const pairs = (line) =>
  Object.fromEntries(
    [...line.matchAll(/(\w+):\s*(-?[\d.]+|inf|-inf)/g)].map((m) => [m[1], Number(m[2])]),
  )

/**
 * The mix's integrated loudness (LUFS), true peak (dBTP) and the silences longer than
 * `maxSilence` seconds.
 * @param {string} file
 * @param {{ maxSilence?: number }} [options]
 */
export function audioSignal(file, { maxSilence = 3 } = {}) {
  const r = run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    '-map',
    '0:a:0',
    '-af',
    `ebur128=peak=true:framelog=quiet,silencedetect=n=${SILENCE_DB}dB:d=${maxSilence}`,
    '-f',
    'null',
    '-',
  ])
  const summary = r.err.slice(r.err.lastIndexOf('Summary:'))
  const integrated = Number(/I:\s*(-?[\d.]+|-inf)\s*LUFS/.exec(summary)?.[1] ?? NaN)
  const truePeak = Number(/True peak:\s*Peak:\s*(-?[\d.]+|-inf)/.exec(summary)?.[1] ?? NaN)
  /** @type {{ start: number, end: number }[]} */
  const silences = []
  let start
  for (const line of r.err.split('\n')) {
    const p = pairs(line)
    if (p.silence_start !== undefined) start = p.silence_start
    if (p.silence_end !== undefined) {
      silences.push({ start: start ?? p.silence_end - p.silence_duration, end: p.silence_end })
      start = undefined
    }
  }
  // a silence running to the end has no end line
  if (start !== undefined) silences.push({ start, end: Infinity })
  return { integrated, truePeak, silences }
}

/**
 * The black stretches (at least 0.5 s) and the frozen ones (longer than `maxFreeze` seconds).
 * @param {string} file
 * @param {{ maxFreeze?: number }} [options]
 */
export function videoSignal(file, { maxFreeze = 1.5 } = {}) {
  const r = run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    file,
    '-map',
    '0:v:0',
    '-vf',
    `blackdetect=d=${BLACK_MIN},freezedetect=n=${FREEZE_DB}dB:d=${maxFreeze}`,
    '-f',
    'null',
    '-',
  ])
  /** @type {{ start: number, end: number }[]} */
  const black = []
  /** @type {{ start: number, end: number }[]} */
  const frozen = []
  let freeze
  for (const line of `${r.out}\n${r.err}`.split('\n')) {
    const p = pairs(line)
    if (p.black_start !== undefined && p.black_end !== undefined)
      black.push({ start: p.black_start, end: p.black_end })
    const f = /lavfi\.freezedetect\.freeze_(start|end)[=:]\s*(-?[\d.]+)/.exec(line)
    if (f?.[1] === 'start') freeze = Number(f[2])
    if (f?.[1] === 'end' && freeze !== undefined) {
      frozen.push({ start: freeze, end: Number(f[2]) })
      freeze = undefined
    }
  }
  if (freeze !== undefined) frozen.push({ start: freeze, end: Infinity })
  return { black, frozen }
}

/**
 * The decoded mix as 32-bit float samples, interleaved, at `rate` (absent: the stream's own).
 * @param {string} file
 * @param {{ rate?: number, mono?: boolean }} [options]
 * @returns {Float32Array}
 */
export function decodeAudio(file, { rate, mono = false } = {}) {
  const r = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-map',
      '0:a:0',
      ...(mono ? ['-ac', '1'] : []),
      ...(rate ? ['-ar', String(rate)] : []),
      '-f',
      'f32le',
      '-acodec',
      'pcm_f32le',
      '-',
    ],
    { maxBuffer: 1024 * 1024 * 1024 },
  )
  if (r.error) throw r.error
  const b = r.stdout
  return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + (b.length & ~3)))
}

/**
 * Runs of at least three samples in a row at full scale, per channel of interleaved samples.
 * @param {Float32Array} samples
 * @param {number} channels
 */
export function clippedRuns(samples, channels = 1) {
  let runs = 0
  for (let ch = 0; ch < channels; ch++) {
    let n = 0
    for (let i = ch; i < samples.length; i += channels) {
      if (Math.abs(samples[i]) >= FULL_SCALE) n++
      else {
        if (n >= CLIP_RUN) runs++
        n = 0
      }
    }
    if (n >= CLIP_RUN) runs++
  }
  return runs
}

const s2 = (v) => (Number.isFinite(v) ? `${v.toFixed(2)} s` : 'the end')
const spans = (list) => list.map((x) => `${s2(x.start)}-${s2(x.end)}`).join(', ')

/**
 * The signal checks as report entries: { name, status: 'passed' | 'warning' | 'failed', detail }.
 * @param {string} file
 * @param {{ audio?: { channels: number, seconds: number } | null, videoSeconds: number, fps: number, maxSilence?: number, maxFreeze?: number }} o
 */
export function signalChecks(file, o) {
  /** @type {{ name: string, status: 'passed' | 'warning' | 'failed', detail: string }[]} */
  const checks = []
  /**
   * @param {string} name
   * @param {boolean} ok
   * @param {string} detail
   * @param {'warning' | 'failed'} [worst]
   */
  const add = (name, ok, detail, worst = 'failed') =>
    checks.push({ name, status: ok ? 'passed' : worst, detail })
  if (o.audio) {
    const a = audioSignal(file, { maxSilence: o.maxSilence })
    add(
      `loudness ${LOUDNESS.min} to ${LOUDNESS.max} LUFS`,
      a.integrated >= LOUDNESS.min && a.integrated <= LOUDNESS.max,
      `${a.integrated} LUFS integrated`,
      'warning',
    )
    add(
      `true peak at most ${TRUE_PEAK_MAX} dBTP`,
      a.truePeak <= TRUE_PEAK_MAX,
      `${a.truePeak} dBTP`,
    )
    const clipped = clippedRuns(decodeAudio(file), o.audio.channels)
    add('no clipping', clipped === 0, clipped ? `${clipped} run(s) at full scale` : 'none')
    add(
      `no silence over ${o.maxSilence ?? 3} s`,
      !a.silences.length,
      a.silences.length ? spans(a.silences) : 'none',
      'warning',
    )
    const tolerance = Math.max(0.1, 1 / o.fps)
    add(
      'audio length matches the video',
      Math.abs(o.audio.seconds - o.videoSeconds) <= tolerance + 1e-6,
      `${o.audio.seconds.toFixed(3)} s of audio, ${o.videoSeconds.toFixed(3)} s of video ± ${tolerance.toFixed(3)} s`,
    )
  }
  const v = videoSignal(file, { maxFreeze: o.maxFreeze })
  add('no black stretch', !v.black.length, v.black.length ? spans(v.black) : 'none', 'warning')
  add(
    `no frozen stretch over ${o.maxFreeze ?? 1.5} s`,
    !v.frozen.length,
    v.frozen.length ? spans(v.frozen) : 'none',
    'warning',
  )
  return checks
}
