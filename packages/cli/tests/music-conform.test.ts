// SPDX-License-Identifier: Apache-2.0
// Film timing in the music command (docs/spec/music/cli-and-acceptance.md, Film timing).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { newScore, parseMusicFile } from '@gladoffice/music-core'
import { renderMusic, songStems } from '../src/formats/music'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** stage 2 run 07: seven cuts and the lock-up off the grid with a 0.45 s gap before it */
const ANCHORS = [
  ...[1.5, 2.1, 3.0, 4.8, 5.4, 6.3, 8.1].map((t) => ({ t, role: 'hit' })),
  { t: 11.9467, role: 'stop', silenceBefore: 0.45 },
]

it('names ignored anchor fields', async () => {
  const dir = tempDir()
  const file = writeJson(
    dir,
    { extra: true, anchors: [{ t: 1, role: 'hit', silenceBefor: 0.1 }] },
    'a.json',
  )
  const r = await cli(['music', 'conform', '--anchors', file], dir)
  expect(r.code, r.stdout).toBe(0)
  expect(r.json().warnings).toMatchObject([
    { message: expect.stringContaining('extra') },
    { message: expect.stringContaining('silenceBefore') },
  ])
})

async function song(dir: string, name = 'song.gladmusic') {
  const r = await cli(['music', 'create', '--out', name], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, name)
}

function writeJson(dir: string, value: unknown, name: string) {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(value))
  return path
}

/** The RIFF data chunk's 16-bit frames (stereo) */
/** a 16-bit stereo WAV's data chunk (the file may carry a tags chunk too) */
function wavData(bytes: Buffer): Buffer {
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4)
    if (bytes.toString('latin1', at, at + 4) === 'data')
      return bytes.subarray(at + 8, at + 8 + size)
    at += 8 + size + (size % 2)
  }
  throw new Error('no data chunk')
}
// the song's tags (a LIST INFO after the data chunk) are not frames
const wavFrames = (bytes: Buffer) => wavData(bytes).length / 4

describe('music film timing', () => {
  it('music conform prints the plan and its ops and writes nothing without --apply', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const before = readFileSync(path, 'utf8')
    const anchors = writeJson(dir, ANCHORS, 'anchors.json')
    const r = await cli(['music', 'conform', path, '--anchors', anchors], dir)
    expect(r.code, r.stdout).toBe(0)
    const { detail, summary } = r.json()
    expect(summary).toMatch(/^9 bar\(s\) at 100 BPM/)
    expect(summary).toContain('5/8 (2+3) 93.943759 bpm rit.')
    expect(detail.bars.map((b: { timeSig: number[] }) => b.timeSig[0])).toEqual([
      5, 5, 6, 5, 6, 6, 5, 2, 6,
    ])
    for (const a of detail.anchors) expect(Math.abs(a.errorMs)).toBeLessThanOrEqual(0.1)
    // the starter's auto tracks rest in the gap
    expect(detail.ops).toContainEqual({
      op: 'setTrackPattern',
      track: 'pad',
      section: 'gap1',
      pattern: null,
    })
    expect(readFileSync(path, 'utf8')).toBe(before)
    // without a file: a plan for a new score; --apply needs the file
    const bare = await cli(['music', 'conform', '--anchors', anchors, '--tempo', '100'], dir)
    expect(bare.code, bare.stdout).toBe(0)
    expect(bare.json().detail.pulse).toBeCloseTo(0.3, 9)
    const refused = await cli(['music', 'conform', '--anchors', anchors, '--apply'], dir)
    expect(refused.json().code).toBe('missing_argument')
    const bad = writeJson(
      dir,
      [
        { t: 2, role: 'hit' },
        { t: 1, role: 'hit' },
      ],
      'bad.json',
    )
    const wrong = await cli(['music', 'conform', '--anchors', bad], dir)
    expect(wrong.json()).toMatchObject({ code: 'invalid_argument', detail: { index: 1 } })
  })

  it('music conform --apply writes the plan into the file atomically', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const anchors = writeJson(dir, ANCHORS, 'anchors.json')
    const r = await cli(['music', 'conform', path, '--anchors', anchors, '--apply'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.check.errors).toBe(0)
    const doc = parseMusicFile(readFileSync(path))
    expect(doc.form).toEqual(['cue1', 'gap1', 'cue2'])
    expect(doc.sections.find((s) => s.id === 'gap1')!.cutTails).toBe(true)
    // the bar times as read gives them
    const read = await cli(['music', 'read', path, '--timeline'], dir)
    const starts = read.json().detail.timeline.bars.map((b: { start: number }) => b.start)
    for (const t of [1.5, 3, 4.8, 6.3, 8.1, 11.9467])
      expect(starts.some((s: number) => Math.abs(s - t) < 1e-6)).toBe(true)
  })

  it("music read --timeline lists each bar's start second", async () => {
    const dir = tempDir()
    const path = await song(dir)
    const plain = await cli(['music', 'read', path], dir)
    expect(plain.json().summary).toContain('8 bar(s), 7 track(s), 19.2 s')
    expect(plain.json().detail.timeline).toBeUndefined()
    const human = await run(['music', 'read', path, '--timeline'], { cwd: dir, env })
    expect(human.stdout).toContain('2 a/2 2.400 s 4/4 100 bpm')
    expect(human.stdout).toContain('end 19.200 s')
  })

  it('a render holds the bars of rest at the end of the score, and --end reaches into them', async () => {
    const doc = newScore()
    doc.global.bpm = 120
    const track = doc.tracks.find((t) => t.kind === 'notes')
    doc.tracks = [track!]
    const quarter = { pitch: 60, dur: { base: 4 as const } }
    const rests = Array.from({ length: 9 }, () => ({ notes: {} }))
    doc.sections = [{ id: 'a', name: 'A', bars: [{ notes: { [track!.id]: [quarter] } }, ...rests] }]
    doc.form = ['a']
    const seconds = async (options: object) =>
      (await renderMusic(doc, 'wav', options)).detail.seconds
    // the reverb ends in the second bar
    expect(await seconds({})).toBe(20)
    expect(await seconds({ end: 16 })).toBe(16)
    expect(await seconds({ end: 99 })).toBe(20)
    expect(await seconds({ tail: true })).toBe(20)
    const { stems } = await songStems(doc, { lossy: false, muted: false, tail: false })
    expect(stems.length / stems.sampleRate).toBe(20)
  })

  it("music render without --end stops at the score's end with a short fade; --tail keeps the tail", async () => {
    const dir = tempDir()
    const path = await song(dir)
    const cut = await cli(['music', 'render', path, '--out', 'cut.wav'], dir)
    expect(cut.code, cut.stdout).toBe(0)
    expect(cut.json().detail.seconds).toBe(19.2)
    const bytes = readFileSync(join(dir, 'cut.wav'))
    expect(wavFrames(bytes)).toBe(Math.round(19.2 * 44100))
    // the last frame is faded to silence
    const data = wavData(bytes)
    expect(data.readInt16LE(data.length - 4)).toBe(0)
    const tail = await cli(['music', 'render', path, '--out', 'tail.wav', '--tail'], dir)
    expect(tail.json().detail.seconds).toBeGreaterThan(20)
  }, 120_000)

  it('music apply reports a cascade failure once with the count of later ops that refer to it', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const ops = [
      { op: 'addTrack', kind: 'notes', id: 'ping+0.0', name: 'Ping' },
      ...Array.from({ length: 5 }, (_, i) => ({
        op: 'setTrackMix',
        track: 'ping+0.0',
        gainDb: -i,
      })),
      { op: 'setNote', section: 'a', bar: 99, note: 1, pitch: 'C5' },
    ]
    const r = await cli(['music', 'apply', path, '--ops', writeJson(dir, ops, 'ops.json')], dir)
    expect(r.code).toBe(1)
    const err = r.json()
    expect(err.detail.failures).toHaveLength(2)
    expect(err.detail.failures[0].message).toContain(
      '5 later op(s) refer to it (1, 2, 3, 4, 5) and were rejected with it',
    )
    expect(err.detail.failures[1]).toMatchObject({ index: 6, op: 'setNote' })
    expect(err.detail.batch).toMatchObject({ total: 7, applied: 0, failed: 7 })
  })

  it('music apply --quiet gives counts instead of per-op records', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const ops = writeJson(
      dir,
      [
        { op: 'setBar', section: 'a', bar: 1, tempo: 90 },
        { op: 'setBar', section: 'a', bar: 2, tempo: 95 },
        { op: 'setMeta', title: 'Cue' },
      ],
      'ops.json',
    )
    const r = await cli(['music', 'apply', path, '--ops', ops, '--quiet'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.records).toBeUndefined()
    expect(r.json().detail.applied).toEqual({ setBar: 2, setMeta: 1 })
  })
})
