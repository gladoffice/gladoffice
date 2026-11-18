// SPDX-License-Identifier: Apache-2.0
/**
 * Verifies an exported MP4 against the video it came from (docs/spec/video.md, 6, MP4 delivery
 * check): production tooling only, never part of the app. It needs ffprobe and ffmpeg on PATH.
 *
 *   node tools/verify-mp4.mjs <file.mp4> --glad <file.glad|template.json> [--fps 30]
 *     [--size <w>x<h>] [--audio auto|required|silent|any] [--audio-codec aac] [--json]
 *
 * The expected values come from the document (its size, its length by the editor's own
 * `videoLength`, sound required when it has audio clips) or from the flags, never from the MP4.
 * Checks: one H.264 yuv420p video stream; width, height and frame rate; the length within
 * max(0.1 s, one frame); a full decode without errors; a seek to the first, middle and last frame
 * that decodes; the audio policy (AAC when present, or the codec `--audio-codec` names). Prints each check as passed or failed and
 * the file's SHA-256; exits 1 when a check fails, 2 on a usage error.
 */
import '../packages/templates/tools/lib/ts-imports.mjs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const { videoLength } = await import('@gladoffice/artboard/video/model')

/** a tool's output, or its error */
function run(cmd, args) {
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

/** "30000/1001" or "30" as a number */
const rate = (s) => {
  const [n, d = '1'] = String(s ?? '0').split('/')
  return Number(d) ? Number(n) / Number(d) : 0
}

/**
 * The expected values of a video document (a .glad, or a template JSON that holds one under
 * `doc`): { width, height, fps, durationMs, audio: 'required' | 'silent' | 'any', audioCodec }.
 * @param {any} data
 * @param {{ fps?: number, size?: string, audio?: string, audioCodec?: string }} [options]
 */
export function expectedFromDocument(data, { fps = 30, size, audio = 'auto', audioCodec = 'aac' } = {}) {
  const doc = data.doc ?? data
  if (!Array.isArray(doc.pages)) throw new Error('the document has no pages')
  const [width, height] = size ? size.split('x').map(Number) : [doc.width, doc.height]
  const sound = (doc.audio ?? []).length > 0 ? 'required' : 'silent'
  return {
    width,
    height,
    fps,
    durationMs: videoLength(doc),
    audio: audio === 'auto' ? sound : audio,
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
  const r = run('ffmpeg', ['-v', 'error', '-ss', seconds.toFixed(3), '-i', file, '-map', '0:v:0', '-frames:v', '1', '-f', 'framemd5', '-'])
  return r.code === 0 && /^\d+,/m.test(r.out)
}

/**
 * Verifies `file` against `expected` (expectedFromDocument). Returns { file, sha256, expected,
 * checks: [{ name, status: 'passed' | 'failed', detail }], ok }.
 */
export async function verifyMp4(file, expected) {
  const checks = []
  const check = (name, pass, detail) => checks.push({ name, status: pass ? 'passed' : 'failed', detail })
  const probe = run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])
  if (probe.code !== 0) {
    check('probe', false, probe.err || 'ffprobe failed')
    return { file, sha256: await sha256(file), expected, checks, ok: false }
  }
  const { streams = [], format = {} } = JSON.parse(probe.out)
  const videos = streams.filter((s) => s.codec_type === 'video')
  const audios = streams.filter((s) => s.codec_type === 'audio')
  const v = videos[0] ?? {}
  check('one H.264 yuv420p video stream', videos.length === 1 && v.codec_name === 'h264' && v.pix_fmt === 'yuv420p', `${videos.length} video stream(s): ${videos.map((s) => `${s.codec_name} ${s.pix_fmt}`).join(', ') || 'none'}`)
  check('size', v.width === expected.width && v.height === expected.height, `${v.width}x${v.height}, expected ${expected.width}x${expected.height}`)
  const fps = rate(v.avg_frame_rate) || rate(v.r_frame_rate)
  check('frame rate', Math.abs(fps - expected.fps) < 0.01, `${fps.toFixed(3)} fps, expected ${expected.fps}`)
  const seconds = Number(format.duration ?? v.duration ?? 0)
  const tolerance = Math.max(0.1, 1 / expected.fps)
  const want = expected.durationMs / 1000
  check('duration', Math.abs(seconds - want) <= tolerance + 1e-6, `${seconds.toFixed(3)} s, expected ${want.toFixed(3)} s ± ${tolerance.toFixed(3)} s`)
  const decode = run('ffmpeg', ['-v', 'error', '-i', file, '-map', '0', '-f', 'null', '-'])
  check('full decode', decode.code === 0 && !decode.err, decode.err.split('\n').slice(0, 3).join('; ') || 'no errors')
  const last = Math.max(0, seconds - 1.5 / (fps || expected.fps))
  const seeks = [0, seconds / 2, last].map((t) => /** @type {[number, boolean]} */ ([t, decodesAt(file, t)]))
  check('seek first, middle, last frame', seeks.every(([, ok]) => ok), seeks.map(([t, ok]) => `${t.toFixed(2)} s ${ok ? 'ok' : 'no frame'}`).join(', '))
  const codec = audios.every((s) => s.codec_name === expected.audioCodec)
  const policy =
    expected.audio === 'required' ? audios.length > 0 && codec : expected.audio === 'silent' ? audios.length === 0 : codec
  check(`audio (${expected.audio}, ${expected.audioCodec})`, policy, audios.length ? audios.map((s) => s.codec_name).join(', ') : 'no audio stream')
  return { file, sha256: await sha256(file), expected, checks, ok: checks.every((c) => c.status === 'passed') }
}

/** a report as text */
export function formatVerify(report) {
  return [
    report.file,
    ...report.checks.map((c) => `  ${c.status === 'passed' ? 'passed' : 'FAILED'}  ${c.name}: ${c.detail}`),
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
  const audioCodec = opt('--audio-codec') ?? 'aac'
  const json = args.includes('--json')
  const [file] = args.filter((a) => !a.startsWith('--'))
  if (!file || !glad || !['auto', 'required', 'silent', 'any'].includes(audio) || (size && !/^\d+x\d+$/.test(size))) {
    console.error('usage: node tools/verify-mp4.mjs <file.mp4> --glad <file.glad|template.json> [--fps 30] [--size <w>x<h>] [--audio auto|required|silent|any] [--audio-codec aac] [--json]')
    process.exit(2)
  }
  if (!hasFfmpeg()) {
    console.error('verify-mp4: ffprobe and ffmpeg are needed on PATH')
    process.exit(2)
  }
  const expected = expectedFromDocument(JSON.parse(readFileSync(glad, 'utf8')), { fps, size, audio, audioCodec })
  const report = await verifyMp4(file, expected)
  console.log(json ? JSON.stringify(report, null, 2) : formatVerify(report))
  process.exit(report.ok ? 0 : 1)
}
