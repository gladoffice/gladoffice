// SPDX-License-Identifier: Apache-2.0
// docs/spec/video.md, 6, A/V sync: tools/av-sync.mjs (the event table, onsets in a mix) and
// verify-mp4 --sync on tiny MP4s made by ffmpeg, skipped where ffmpeg (with libx264) is missing.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import '../../packages/templates/tools/lib/ts-imports.mjs'
import { SYNC_RATE, clipSounds, onsetNear, soundEvents, syncOffsets } from '../av-sync.mjs'
import { expectedFromDocument, hasFfmpeg, verifyMp4 } from '../verify-mp4.mjs'

const usable =
  hasFfmpeg() &&
  /libx264/.test(
    spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '',
  )
const skip = usable ? false : 'ffmpeg with libx264 is not on PATH'
const { renderSfx } = await import('@gladoffice/music-core/sfx')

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
  // at their starts; the music is no event, and a clip 20 ms after another is the same event
  assert.deepEqual(
    events.map((e) => [e.role, e.name, e.time, e.sounds.length]),
    [
      ['effect', 'pop', 300, 1],
      ['transition', 'whoosh', 1000, 1],
      ['sfx clip', 'Thud', 1500, 2],
    ],
  )
  assert.deepEqual(
    events[2].sounds.map((s) => [s.src.slice(0, 5), s.start, s.volume]),
    [
      ['thud', 1500, 1],
      ['data:', 1520, 1],
    ],
  )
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

/** a working folder for the MP4s of these tests */
const work = () => (dir ??= mkdtempSync(join(tmpdir(), 'gladoffice-av-sync-')))

/** the sound effects of the waveform tests: [id, start ms, volume], all under the bed */
const PLACED = [
  ['thud', 400, 0.3],
  ['chime', 1000, 0.25],
  ['pop', 1700, 0.3],
  ['click', 2300, 0.3],
  ['whoosh', 2700, 0.3],
]
const SECONDS = 6

/**
 * A louder music-like bed: a sustained C major chord and a kick on every beat, two of them
 * 50 ms from an event (the rise an onset detector would take).
 */
function musicBed() {
  const rate = SYNC_RATE
  const out = new Float32Array(SECONDS * rate)
  let seed = 11
  const noise = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    for (const f of [261.63, 329.63, 392, 523.25]) out[i] += 0.08 * Math.sin(2 * Math.PI * f * t)
    const beat = (t - 0.25) % 0.5
    if (t >= 0.25)
      out[i] +=
        0.5 * Math.sin(2 * Math.PI * 55 * beat) * Math.exp(-beat / 0.08) +
        0.4 * noise() * Math.exp(-beat / 0.01)
  }
  return out
}

/** a 6 s MP4 (AAC) of the bed with the sound effects at their times, moved by `shift` ms */
function mixMp4(name, shift = {}) {
  const rate = SYNC_RATE
  const mix = musicBed()
  for (const [id, start, volume] of PLACED) {
    if (shift[id] === null) continue
    const sound = renderSfx(id, rate)
    const at = Math.round(((start + (shift[id] ?? 0)) * rate) / 1000)
    for (let i = 0; i < sound.length && at + i < mix.length; i++) mix[at + i] += volume * sound[i]
  }
  const raw = join(work(), `${name}.f32`)
  writeFileSync(raw, Buffer.from(mix.buffer))
  const out = join(work(), `${name}.mp4`)
  const r = spawnSync('ffmpeg', [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc=size=64x48:rate=30:duration=${SECONDS}`,
    '-f',
    'f32le',
    '-ar',
    String(rate),
    '-ac',
    '1',
    '-i',
    raw,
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

/** the video of the waveform tests: its sound effects as clips of the sfx lane */
const placedVideo = () =>
  video(
    [SECONDS * 1000],
    PLACED.map(([id, start, volume]) => ({
      id,
      track: 'sfx',
      src: id,
      name: id,
      start,
      duration: Math.round((renderSfx(id, SYNC_RATE).length * 1000) / SYNC_RATE),
      volume,
    })),
  )

/** verify-mp4 --sync on an MP4 of the waveform tests: the sync check and the offset per sound */
async function syncOf(file) {
  const doc = placedVideo()
  const report = await verifyMp4(file, await expectedFromDocument(doc), { events: soundEvents(doc) })
  return {
    check: report.checks.find((c) => c.name.startsWith('A/V sync')),
    by: Object.fromEntries(report.sync.map((e) => [e.name, e])),
  }
}

test(
  'sounds under a louder music bed are found by their waveform within a frame',
  { skip },
  async () => {
    const { check, by } = await syncOf(mixMp4('placed'))
    assert.equal(check.status, 'passed', check.detail)
    for (const [id] of PLACED) {
      assert.equal(by[id].method, 'waveform', id)
      assert.ok(Math.abs(by[id].offset) <= 2, `${id}: ${by[id].offset} ms`)
    }
  },
)

test('a sound shifted by 80 ms is reported 80 ms late', { skip }, async () => {
  const { check, by } = await syncOf(mixMp4('shifted', { pop: 80 }))
  assert.equal(check.status, 'failed')
  assert.match(check.detail, /pop: \+(7[89]|8[012]) ms/)
  assert.ok(Math.abs(by.pop.offset - 80) <= 2, `pop: ${by.pop.offset} ms`)
  for (const [id] of PLACED.filter(([id]) => id !== 'pop'))
    assert.ok(Math.abs(by[id].offset) <= 2, `${id}: ${by[id].offset} ms`)
})

test('a sound missing from the mix is reported not found', { skip }, async () => {
  const { check, by } = await syncOf(mixMp4('missing', { pop: null }))
  assert.equal(check.status, 'failed')
  assert.match(check.detail, /pop: not found/)
  assert.equal(by.pop.offset, undefined)
  for (const [id] of PLACED.filter(([id]) => id !== 'pop'))
    assert.ok(Math.abs(by[id].offset) <= 2, `${id}: ${by[id].offset} ms`)
})

test('an MP4 whose sound is late fails the sync check', { skip }, async () => {
  /** a 2 s MP4 with hits at `times` (s) */
  const make = (name, times) => {
    const out = join(work(), name)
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
  const onTime = await verifyMp4(make('on-time.mp4', [0.5, 1.3]), await expectedFromDocument(doc), {
    events,
  })
  assert.equal(
    onTime.checks.find((c) => name(c.name)).status,
    'passed',
    JSON.stringify(onTime.sync),
  )
  assert.ok(onTime.sync.every((e) => Math.abs(e.offset) <= 34))
  const late = await verifyMp4(make('late.mp4', [0.6, 1.4]), await expectedFromDocument(doc), { events })
  const check = late.checks.find((c) => name(c.name))
  assert.equal(check.status, 'failed')
  assert.match(check.detail, /\+\d+ ms/)
  assert.deepEqual(
    late.sync.map((e) => Math.round(e.offset / 10) * 10),
    [100, 100],
  )
})

test('the sound inside a clip is reported not checked, never passed', { skip }, async () => {
  const film = join(work(), 'shot.mp4')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x48:rate=30:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', film])
  assert.equal(r.status, 0, String(r.stderr))
  // a hybrid film: one scene playing the shot, whose sound is its own
  const doc = video([1000])
  doc.pages[0].elements = [
    { ...shape('shot'), type: 'media', kind: 'video', mimeType: 'video/mp4', src: `data:video/mp4;base64,${readFileSync(film).toString('base64')}` },
  ]
  assert.deepEqual(soundEvents(doc), [])
  assert.deepEqual(await clipSounds(doc), [{ time: 0, name: 'video' }])
  const report = await verifyMp4(film, await expectedFromDocument(doc), { events: [], clips: await clipSounds(doc) })
  const check = report.checks.find((c) => c.name.startsWith('A/V sync'))
  assert.equal(check.status, 'not checked')
  assert.match(check.detail, /inside video \(from 0\.000 s\): not checked/)
  assert.equal(report.ok, true)
})
