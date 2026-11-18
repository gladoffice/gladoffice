// SPDX-License-Identifier: Apache-2.0
// docs/spec/video.md, 6, MP4 delivery check: tools/verify-mp4.mjs on tiny MP4s made by ffmpeg.
// Skipped where ffmpeg (with libx264) is missing, so CI stays portable.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, test } from 'node:test'
import { expectedFromDocument, hasFfmpeg, verifyMp4 } from '../verify-mp4.mjs'

const usable =
  hasFfmpeg() && /libx264/.test(spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '')
const skip = usable ? false : 'ffmpeg with libx264 is not on PATH'

/** a 64 × 48 video document of one 1 s scene, with or without an audio clip */
const doc = (audio) => ({
  kind: 'video',
  width: 64,
  height: 48,
  pages: [{ id: 'p1', advanceAfter: 1000, elements: [] }],
  audio: audio ? [{ id: 'm', track: 'music', piece: 'x', start: 0, duration: 1000 }] : [],
})

let dir
const files = {}
before(() => {
  if (!usable) return
  dir = mkdtempSync(join(tmpdir(), 'gladoffice-verify-mp4-'))
  const make = (name, extra) => {
    const out = join(dir, name)
    const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=30:duration=1', ...extra, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-shortest', '-y', out])
    assert.equal(r.status, 0, String(r.stderr))
    files[name] = out
  }
  make('sound.mp4', ['-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:a', 'aac'])
  make('silent.mp4', [])
  const tone = (name, expr, seconds = 1) =>
    make(name, ['-f', 'lavfi', '-i', `aevalsrc=${expr}:d=${seconds}`, '-c:a', 'aac'])
  // about -15 LUFS; a peak at full scale; a clipped sine
  tone('level.mp4', '0.27*sin(2*PI*440*t)')
  tone('peak.mp4', '0.99*sin(2*PI*440*t)')
  tone('clipped.mp4', 'clip(1.6*sin(2*PI*440*t)\\,-1\\,1)')
  // a 4 s film: a tone for 0.5 s, then 3.5 s of silence
  const quiet = join(dir, 'quiet.mp4')
  const q = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=30:duration=4', '-f', 'lavfi', '-i', 'aevalsrc=0.27*sin(2*PI*440*t)*lt(t\\,0.5):d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', quiet])
  assert.equal(q.status, 0, String(q.stderr))
  files['quiet.mp4'] = quiet
  // 1 s of black, 1 s moving, 2.5 s of one still colour
  const still = join(dir, 'still.mp4')
  const b = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=black:size=64x48:rate=30:duration=1', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=30:duration=1', '-f', 'lavfi', '-i', 'color=red:size=64x48:rate=30:duration=2.5', '-filter_complex', '[0][1][2]concat=n=3:v=1:a=0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', still])
  assert.equal(b.status, 0, String(b.stderr))
  files['still.mp4'] = still
})
after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const failed = (report) => report.checks.filter((c) => c.status === 'failed').map((c) => c.name)
const warned = (report) => report.checks.filter((c) => c.status === 'warning').map((c) => c.name)
/** a document of `ms` with sound */
const long = (ms, audio = true) => ({ ...doc(audio), pages: [{ id: 'p1', advanceAfter: ms, elements: [] }] })

test('expected values come from the document, not the MP4', () => {
  assert.deepEqual(expectedFromDocument(doc(true)), {
    width: 64,
    height: 48,
    fps: 30,
    durationMs: 1000,
    audio: 'required',
    audioCodec: 'aac',
  })
  assert.equal(expectedFromDocument({ doc: doc(false) }).audio, 'silent')
  assert.deepEqual(
    [expectedFromDocument(doc(false), { size: '1080x1920' }).width, expectedFromDocument(doc(false), { fps: 25 }).fps],
    [1080, 25],
  )
})

test('a matching MP4 passes every check and reports its SHA-256', { skip }, async () => {
  const report = await verifyMp4(files['sound.mp4'], expectedFromDocument(doc(true)))
  assert.deepEqual(failed(report), [])
  assert.equal(report.ok, true)
  assert.match(report.sha256, /^[0-9a-f]{64}$/)
  assert.deepEqual(
    report.checks.map((c) => c.name),
    [
      'one H.264 yuv420p video stream',
      'size',
      'frame rate',
      'duration',
      'full decode',
      'seek first, middle, last frame',
      'audio (required, aac)',
      'loudness -16 to -14 LUFS',
      'true peak at most -1 dBTP',
      'no clipping',
      'no silence over 3 s',
      'audio length matches the video',
      'no black stretch',
      'no frozen stretch over 1.5 s',
    ],
  )
  // the default sine is about -21 LUFS: a warning, never a failure
  assert.deepEqual(warned(report), ['loudness -16 to -14 LUFS'])
  const level = await verifyMp4(files['level.mp4'], expectedFromDocument(doc(true)))
  assert.deepEqual([failed(level), warned(level)], [[], []], JSON.stringify(level.checks))
  const silent = await verifyMp4(files['silent.mp4'], expectedFromDocument(doc(false)))
  assert.equal(silent.ok, true, JSON.stringify(silent.checks))
  assert.deepEqual(
    silent.checks.slice(-2).map((c) => c.name),
    ['no black stretch', 'no frozen stretch over 1.5 s'],
  )
})

test('a peaking or clipped mix fails', { skip }, async () => {
  const peak = await verifyMp4(files['peak.mp4'], expectedFromDocument(doc(true)))
  assert.ok(failed(peak).includes('true peak at most -1 dBTP'), JSON.stringify(peak.checks))
  assert.equal(peak.ok, false)
  const clipped = await verifyMp4(files['clipped.mp4'], expectedFromDocument(doc(true)))
  assert.ok(failed(clipped).includes('no clipping'), JSON.stringify(clipped.checks))
})

test('a long silence warns, and the limit is an option', { skip }, async () => {
  const report = await verifyMp4(files['quiet.mp4'], expectedFromDocument(long(4000)))
  assert.deepEqual(warned(report).filter((n) => n.startsWith('no silence')), ['no silence over 3 s'])
  assert.equal(report.ok, true)
  const looser = await verifyMp4(files['quiet.mp4'], expectedFromDocument(long(4000)), { maxSilence: 4 })
  assert.deepEqual(warned(looser).filter((n) => n.startsWith('no silence')), [])
})

test('black and frozen stretches warn', { skip }, async () => {
  const report = await verifyMp4(files['still.mp4'], expectedFromDocument(long(4500, false)))
  assert.deepEqual(warned(report), ['no black stretch', 'no frozen stretch over 1.5 s'])
  assert.equal(report.ok, true)
  assert.match(report.checks.find((c) => c.name === 'no black stretch').detail, /^0\.00 s-1\.0\d s$/)
  const looser = await verifyMp4(files['still.mp4'], expectedFromDocument(long(4500, false)), { maxFreeze: 3 })
  assert.deepEqual(warned(looser), ['no black stretch'])
})

test('an audio track shorter than the video fails', { skip }, async () => {
  const out = join(dir, 'short-audio.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=30:duration=2', '-f', 'lavfi', '-i', 'aevalsrc=0.27*sin(2*PI*440*t):d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-y', out])
  assert.equal(r.status, 0, String(r.stderr))
  const report = await verifyMp4(out, expectedFromDocument(long(2000)))
  assert.deepEqual(failed(report), ['audio length matches the video'])
})

test('a wrong size, frame rate, length or audio policy fails', { skip }, async () => {
  const sound = files['sound.mp4']
  assert.deepEqual(failed(await verifyMp4(sound, expectedFromDocument(doc(true), { size: '128x96' }))), ['size'])
  assert.deepEqual(failed(await verifyMp4(sound, expectedFromDocument(doc(true), { fps: 25 }))), ['frame rate'])
  const longer = { ...doc(true), pages: [{ id: 'p1', advanceAfter: 1200, elements: [] }] }
  assert.deepEqual(failed(await verifyMp4(sound, expectedFromDocument(longer))), ['duration'])
  assert.deepEqual(failed(await verifyMp4(sound, expectedFromDocument(doc(false)))), ['audio (silent, aac)'])
  assert.deepEqual(failed(await verifyMp4(files['silent.mp4'], expectedFromDocument(doc(true)))), ['audio (required, aac)'])
  assert.deepEqual(
    failed(await verifyMp4(sound, expectedFromDocument(doc(true), { audioCodec: 'opus' }))),
    ['audio (required, opus)'],
  )
})

test('a file that is not a video fails the probe', { skip }, async () => {
  const report = await verifyMp4(fileURLToPath(import.meta.url), expectedFromDocument(doc(false)))
  assert.equal(report.ok, false)
})
