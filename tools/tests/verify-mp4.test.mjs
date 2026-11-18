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
})
after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const failed = (report) => report.checks.filter((c) => c.status === 'failed').map((c) => c.name)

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
    ],
  )
  const silent = await verifyMp4(files['silent.mp4'], expectedFromDocument(doc(false)))
  assert.equal(silent.ok, true, JSON.stringify(silent.checks))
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
