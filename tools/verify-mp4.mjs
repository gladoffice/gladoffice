// SPDX-License-Identifier: Apache-2.0
/**
 * Verifies an exported MP4 against the video it came from (docs/spec/video.md, 6, MP4 delivery
 * check): production tooling only, never part of the app. It needs ffprobe and ffmpeg on PATH.
 *
 *   node tools/verify-mp4.mjs <file.mp4> --glad <file.glad|template.json> [--fps 30]
 *     [--size <w>x<h>] [--audio auto|required|silent|any] [--audio-codec auto|aac|opus]
 *     [--max-silence 3] [--max-freeze 1.5] [--sync] [--events <list.json>] [--json]
 *
 * The expected values come from the document (its size, its length by the editor's own
 * `videoLength`, sound required when its export plans any, a clip's own sound included) or
 * from the flags, never from the MP4.
 * Checks: one H.264 yuv420p video stream; width, height and frame rate; the length within
 * max(0.1 s, one frame); a full decode without errors; a seek to the first, middle and last frame
 * that decodes; the audio policy (AAC or Opus, the export's two, or the codec `--audio-codec` names); the
 * signal checks of mp4-signal.mjs (loudness, true peak, clipping, silences, the audio's length,
 * black and frozen stretches); with `--sync`, each sound event within one frame, found by its
 * own waveform (av-sync.mjs; `--events` times a list made elsewhere), the sound inside a clip
 * reported as not checked. Prints each check as passed, warning, failed or not checked and the
 * file's SHA-256; exits 1 when a check fails (a warning does
 * not), 2 on a usage error.
 */
import '../packages/templates/tools/lib/ts-imports.mjs'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import {
  SYNC_RATE,
  clipSounds,
  listedEvents,
  notChecked,
  readDocument,
  soundEvents,
  syncOffsets,
} from './av-sync.mjs'
import { decodeAudio, hasFfmpeg, run, signalChecks } from './mp4-signal.mjs'

export { hasFfmpeg }

const { videoLength } = await import('@gladoffice/artboard/video/model')
const { planVideo } = await import('@gladoffice/artboard/export/video/plan')
const { planAudio } = await import('@gladoffice/artboard/export/video/audio-plan')
const { probeMedia } = await import('@gladoffice/artboard/media/probe')

/** "30000/1001" or "30" as a number */
const rate = (s) => {
  const [n, d = '1'] = String(s ?? '0').split('/')
  return Number(d) ? Number(n) / Number(d) : 0
}

/** the audio codecs the export writes into an MP4: AAC first, Opus where the browser has no AAC encoder */
const EXPORT_CODECS = ['aac', 'opus']

/**
 * Whether the document's export has sound: any sound the export plans (`planAudio`: effect and
 * transition sounds, music, the audio tracks, a clip's sound), a video clip's only when its
 * file carries a sound track (a clip from outside brings its own).
 * @param {any} doc
 */
async function documentSound(doc) {
  const plan = planVideo(doc, { pages: doc.pages.map((_, i) => i), perPage: 5000 })
  const sounds = planAudio(doc, plan)
  if (sounds.some((s) => !s.quiet)) return true
  for (const src of new Set(sounds.map((s) => s.src)))
    if ((await probeMedia(src))?.audio) return true
  return false
}

/**
 * The expected values of a video document (a .glad, or a template JSON that holds one under
 * `doc`): { width, height, fps, durationMs, audio: 'required' | 'silent' | 'any', audioCodec }.
 * `audioCodec` 'auto' takes either codec the export writes (EXPORT_CODECS).
 * @param {any} data
 * @param {{ fps?: number, size?: string, audio?: string, audioCodec?: string }} [options]
 */
export async function expectedFromDocument(
  data,
  { fps = 30, size, audio = 'auto', audioCodec = 'auto' } = {},
) {
  const doc = data.doc ?? data
  if (!Array.isArray(doc.pages)) throw new Error('the document has no pages')
  const [width, height] = size ? size.split('x').map(Number) : [doc.width, doc.height]
  return {
    width,
    height,
    fps,
    durationMs: videoLength(doc),
    audio: audio === 'auto' ? ((await documentSound(doc)) ? 'required' : 'silent') : audio,
    audioCodec,
  }
}

/** the SHA-256 of a file, hex */
export function sha256(file) {
  return new Promise((done, fail) => {
    const hash = createHash('sha256')
    createReadStream(file)
      .on('data', (b) => hash.update(b))
      .on('end', () => done(hash.digest('hex')))
      .on('error', fail)
  })
}

/** whether a seek to `seconds` decodes a video frame */
function decodesAt(file, seconds) {
  const r = run('ffmpeg', [
    '-v',
    'error',
    '-ss',
    seconds.toFixed(3),
    '-i',
    file,
    '-map',
    '0:v:0',
    '-frames:v',
    '1',
    '-f',
    'framemd5',
    '-',
  ])
  return r.code === 0 && /^\d+,/m.test(r.out)
}

/**
 * Verifies `file` against `expected` (expectedFromDocument). Returns { file, sha256, expected,
 * checks: [{ name, status: 'passed' | 'warning' | 'failed', detail }], sync?, ok }; `sync` is
 * the offset of each sound event (soundEvents) when `options.events` is given.
 * @param {string} file
 * @param {Awaited<ReturnType<typeof expectedFromDocument>>} expected
 * `options.clips` (av-sync.mjs `clipSounds`) the clips whose own sound plays: the sync check
 * says it does not measure them ('not checked'), and passes nothing it did not measure.
 * @param {{ maxSilence?: number, maxFreeze?: number, events?: Parameters<typeof syncOffsets>[0], clips?: { time: number, name: string }[] }} [options]
 */
export async function verifyMp4(
  file,
  expected,
  { maxSilence = 3, maxFreeze = 1.5, events, clips = [] } = {},
) {
  /** @type {{ name: string, status: 'passed' | 'warning' | 'failed' | 'not checked', detail: string }[]} */
  const checks = []
  const check = (name, pass, detail) =>
    checks.push({ name, status: pass ? 'passed' : 'failed', detail })
  const probe = run('ffprobe', [
    '-v',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    file,
  ])
  if (probe.code !== 0) {
    check('probe', false, probe.err || 'ffprobe failed')
    return { file, sha256: await sha256(file), expected, checks, ok: false }
  }
  const { streams = [], format = {} } = JSON.parse(probe.out)
  const videos = streams.filter((s) => s.codec_type === 'video')
  const audios = streams.filter((s) => s.codec_type === 'audio')
  const v = videos[0] ?? {}
  check(
    'one H.264 yuv420p video stream',
    videos.length === 1 && v.codec_name === 'h264' && v.pix_fmt === 'yuv420p',
    `${videos.length} video stream(s): ${videos.map((s) => `${s.codec_name} ${s.pix_fmt}`).join(', ') || 'none'}`,
  )
  check(
    'size',
    v.width === expected.width && v.height === expected.height,
    `${v.width}x${v.height}, expected ${expected.width}x${expected.height}`,
  )
  const fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate)
  check(
    'frame rate',
    Math.abs(fps - expected.fps) < 0.01,
    `${fps.toFixed(3)} fps, expected ${expected.fps}`,
  )
  const seconds = Number(format.duration ?? v.duration ?? 0)
  const tolerance = Math.max(0.1, 1 / expected.fps)
  const want = expected.durationMs / 1000
  check(
    'duration',
    Math.abs(seconds - want) <= tolerance + 1e-6,
    `${seconds.toFixed(3)} s, expected ${want.toFixed(3)} s ± ${tolerance.toFixed(3)} s`,
  )
  const decode = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0', '-f', 'null', '-'])
  check(
    'full decode',
    decode.code === 0 && !decode.err,
    decode.err.split('\n').slice(0, 3).join('; ') || 'no errors',
  )
  const last = Math.max(0, seconds - 1.5 / (fps || expected.fps))
  const seeks = [0, seconds / 2, last].map(
    (t) => /** @type {[number, boolean]} */ ([t, decodesAt(file, t)]),
  )
  check(
    'seek first, middle, last frame',
    seeks.every(([, ok]) => ok),
    seeks.map(([t, ok]) => `${t.toFixed(2)} s ${ok ? 'ok' : 'no frame'}`).join(', '),
  )
  const codecs = expected.audioCodec === 'auto' ? EXPORT_CODECS : [expected.audioCodec]
  const codec = audios.every((s) => codecs.includes(s.codec_name))
  const policy =
    expected.audio === 'required'
      ? audios.length > 0 && codec
      : expected.audio === 'silent'
        ? audios.length === 0
        : codec
  check(
    `audio (${expected.audio}, ${codecs.join(' or ')})`,
    policy,
    audios.length ? audios.map((s) => s.codec_name).join(', ') : 'no audio stream',
  )
  const a = audios[0]
  checks.push(
    ...signalChecks(file, {
      audio: a ? { channels: Number(a.channels) || 1, seconds: Number(a.duration ?? 0) } : null,
      videoSeconds: Number(v.duration ?? seconds),
      fps: expected.fps,
      maxSilence,
      maxFreeze,
    }),
  )
  let sync
  if (events) {
    sync = a
      ? syncOffsets(
          events,
          decodeAudio(file, { rate: SYNC_RATE, mono: true }),
          SYNC_RATE,
          expected.fps,
        )
      : []
    const late = sync.filter((e) => !e.ok)
    // nothing measured is no pass: a clip's own sound is not looked into (video.md 6, A/V sync)
    if (!events.length && clips.length)
      checks.push({
        name: 'A/V sync within one frame (0 event(s))',
        status: 'not checked',
        detail: notChecked(clips),
      })
    else
      check(
        `A/V sync within one frame (${events.length} event(s))`,
        !late.length && (a || !events.length),
        !events.length
          ? 'no sound events'
          : !a
            ? 'no audio stream'
            : late.length
              ? late
                  .map(
                    (e) =>
                      `${(e.time / 1000).toFixed(3)} s ${e.name}: ${e.offset === undefined ? 'not found' : `${e.offset > 0 ? '+' : ''}${e.offset} ms`}`,
                  )
                  .join(', ')
              : `worst ${Math.max(...sync.map((e) => Math.abs(e.offset ?? 0)))} ms`,
      )
  }
  if (events?.length && clips.length)
    checks.push({
      name: 'A/V sync inside the clips',
      status: 'not checked',
      detail: notChecked(clips),
    })
  return {
    file,
    sha256: await sha256(file),
    expected,
    checks,
    ...(sync ? { sync } : {}),
    ok: checks.every((c) => c.status !== 'failed'),
  }
}

/** a report as text */
export function formatVerify(report) {
  return [
    report.file,
    ...report.checks.map(
      (c) =>
        `  ${c.status === 'failed' ? 'FAILED ' : c.status === 'warning' ? 'warning' : c.status === 'not checked' ? 'NOT CHECKED' : 'passed '}  ${c.name}: ${c.detail}`,
    ),
    ...(report.sync ?? []).map(
      (e) =>
        `    ${(e.time / 1000).toFixed(3)} s  ${e.name}: ${e.offset === undefined ? 'not found' : `${e.offset > 0 ? '+' : ''}${e.offset} ms`} (${e.method}${e.score === undefined ? '' : ` ${e.score}`})`,
    ),
    `  sha256 ${report.sha256}`,
  ].join('\n')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const opt = (name) => {
    const i = args.indexOf(name)
    return i >= 0 ? args.splice(i, 2)[1] : undefined
  }
  const glad = opt('--glad')
  const fps = Number(opt('--fps') ?? 30)
  const size = opt('--size')
  const audio = opt('--audio') ?? 'auto'
  const audioCodec = opt('--audio-codec') ?? 'auto'
  const maxSilence = Number(opt('--max-silence') ?? 3)
  const maxFreeze = Number(opt('--max-freeze') ?? 1.5)
  const json = args.includes('--json')
  const listed = opt('--events')
  const sync = args.includes('--sync') || listed !== undefined
  const [file] = args.filter((a) => !a.startsWith('--'))
  if (
    !file ||
    !glad ||
    !['auto', 'required', 'silent', 'any'].includes(audio) ||
    (size && !/^\d+x\d+$/.test(size)) ||
    !(maxSilence > 0) ||
    !(maxFreeze > 0)
  ) {
    console.error(
      'usage: node tools/verify-mp4.mjs <file.mp4> --glad <file.glad|template.json> [--fps 30] [--size <w>x<h>] [--audio auto|required|silent|any] [--audio-codec auto|aac|opus] [--max-silence 3] [--max-freeze 1.5] [--sync] [--events <list.json>] [--json]',
    )
    process.exit(2)
  }
  if (!hasFfmpeg()) {
    console.error('verify-mp4: ffprobe and ffmpeg are needed on PATH')
    process.exit(2)
  }
  const data = await readDocument(glad)
  const expected = await expectedFromDocument(data, { fps, size, audio, audioCodec })
  const report = await verifyMp4(file, expected, {
    maxSilence,
    maxFreeze,
    ...(sync
      ? {
          events: listed
            ? listedEvents(JSON.parse(readFileSync(listed, 'utf8')))
            : soundEvents(data),
          clips: listed ? [] : await clipSounds(data),
        }
      : {}),
  })
  console.log(json ? JSON.stringify(report, null, 2) : formatVerify(report))
  process.exit(report.ok ? 0 : 1)
}
