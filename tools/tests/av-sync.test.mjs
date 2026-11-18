// SPDX-License-Identifier: Apache-2.0
// docs/spec/video.md, 6, A/V sync: tools/av-sync.mjs (the event table, onsets in a mix) and
// verify-mp4 --sync on tiny MP4s made by ffmpeg, skipped where ffmpeg (with libx264) is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { onsetNear, soundEvents, syncOffsets } from '../av-sync.mjs'
import { expectedFromDocument, hasFfmpeg, verifyMp4 } from '../verify-mp4.mjs'

const usable =
  hasFfmpeg() &&
  /libx264/.test(
    spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '',
  )
const skip = usable ? false : 'ffmpeg with libx264 is not on PATH'

const shape = (id, animation) => ({
  id,
  type: 'shape',
  shape: 'rect',
  x: 0,
  y: 0,
  width: 10,
  height: 10,
  rotation: 0,
  opacity: 1,
  locked: false,
  hidden: false,
  fill: '#000000',
  ...(animation ? { animation } : {}),
})

/** a 64 × 48 video of `scenes` (ms each) with `audio` clips */
const video = (scenes, audio = []) => ({
  kind: 'video',
  width: 64,
  height: 48,
  pages: scenes.map((ms, i) => ({ id: `p${i}`, advanceAfter: ms, elements: [] })),
  audio,
})

/** a clip of the sfx lane from a user's file: no built-in onset of its own */
const beep = (id, start) => ({
  id,
  track: 'sfx',
  src: 'data:audio/wav;base64,AAAA',
  name: id,
  start,
  duration: 100,
})

test("the event table holds the sound effects, transition sounds and sfx clips on the video's clock", () => {
  const doc = video(
    [1000, 1000],
    [
      { id: 't', track: 'sfx', src: 'thud', name: 'Thud', start: 1500, duration: 400 },
      {
        id: 'm',
        track: 'music',
        src: 'data:audio/wav;base64,AAAA',
        name: 'Music',
        start: 0,
        duration: 2000,
      },
      beep('near', 1520),
    ],
  )
  doc.pages[0].elements.push(
    shape('x', {
      effect: 'fade',
      duration: 300,
      delay: 300,
      trigger: 'auto',
      order: 0,
      sound: 'pop',
    }),
  )
  Object.assign(doc.pages[1], {
    transition: { effect: 'push', duration: 300 },
    transitionSound: 'whoosh',
  })
  const events = soundEvents({ doc })
  assert.deepEqual(
    events.map((e) => [e.role, e.name, e.start]),
    [
      ['effect', 'pop', 300],
      ['transition', 'whoosh', 1000],
      ['sfx clip', 'Thud', 1500],
    ],
  )
  // heard at or after its start (a built-in sound's own onset); the music is no event, and a
  // clip 20 ms after another is the same event
  for (const e of events) assert.ok(e.time >= e.start && e.time - e.start < 100, JSON.stringify(e))
  // a whoosh swells in: listed, not timed
  assert.deepEqual(
    events.map((e) => e.timed),
    [true, false, true],
  )
  assert.equal(syncOffsets(events, new Float32Array(48_000 * 2), 48_000, 30)[1].ok, true)
})

test('onsets found in a mix within a frame of their events', () => {
  const rate = 48_000
  const samples = new Float32Array(3 * rate)
  let seed = 7
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  // a quiet bed of music and noise, three short hits on it
  for (let i = 0; i < samples.length; i++)
    samples[i] = 0.03 * Math.sin((2 * Math.PI * 220 * i) / rate) + 0.005 * noise()
  const hits = [0.5, 1.2, 2.0]
  for (const t of hits)
    for (let i = 0; i < 0.08 * rate; i++)
      samples[Math.round(t * rate) + i] +=
        0.4 * Math.sin((2 * Math.PI * 1000 * i) / rate) * Math.exp(-i / rate / 0.03)
  for (const t of hits)
    assert.ok(Math.abs(onsetNear(samples, rate, t + 0.02) - t) < 0.003, String(t))
  // nothing rises where there is no hit
  assert.equal(onsetNear(samples, rate, 2.6, 0.2), undefined)
  const events = [500, 1200, 2000, 2600].map((time) => ({ time, name: String(time) }))
  assert.deepEqual(
    syncOffsets(events, samples, rate, 30).map((e) => e.ok),
    [true, true, true, false],
  )
})

let dir
after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

test('an MP4 whose sound is late fails the sync check', { skip }, async () => {
  dir = mkdtempSync(join(tmpdir(), 'gladoffice-av-sync-'))
  /** a 2 s MP4 with hits at `times` (s) */
  const make = (name, times) => {
    const out = join(dir, name)
    const gate = times.map((t) => `between(t\\,${t}\\,${t + 0.08})`).join('+')
    const r = spawnSync('ffmpeg', [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc=size=64x48:rate=30:duration=2',
      '-f',
      'lavfi',
      '-i',
      `aevalsrc=0.4*sin(2*PI*1000*t)*(${gate}):d=2`,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-shortest',
      '-y',
      out,
    ])
    assert.equal(r.status, 0, String(r.stderr))
    return out
  }
  const doc = video([2000], [beep('a', 500), beep('b', 1300)])
  const events = soundEvents(doc)
  const name = (n) => n.startsWith('A/V sync')
  const onTime = await verifyMp4(make('on-time.mp4', [0.5, 1.3]), expectedFromDocument(doc), {
    events,
  })
  assert.equal(
    onTime.checks.find((c) => name(c.name)).status,
    'passed',
    JSON.stringify(onTime.sync),
  )
  assert.ok(onTime.sync.every((e) => Math.abs(e.offset) <= 34))
  const late = await verifyMp4(make('late.mp4', [0.6, 1.4]), expectedFromDocument(doc), { events })
  const check = late.checks.find((c) => name(c.name))
  assert.equal(check.status, 'failed')
  assert.match(check.detail, /\+\d+ ms/)
  assert.deepEqual(
    late.sync.map((e) => Math.round(e.offset / 10) * 10),
    [100, 100],
  )
})
