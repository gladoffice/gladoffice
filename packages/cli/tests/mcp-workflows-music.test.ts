// SPDX-License-Identifier: Apache-2.0
// A music workflow over the real MCP server, as an outside agent drives it
// (docs/spec/music.md, Command line and MCP; Score PDF and image).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { parseMusicFile } from '@gladoffice/music-core'
import { defaultRegistry } from '../src/cli'
import { musicSound } from '../src/formats/music'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { tempDir } from './helpers'

/** The x extent of every point in a group's SVG path data. */
function xRange(svg: string, group: string): [number, number] {
  const at = svg.indexOf(`class="${group}"`)
  expect(at, group).toBeGreaterThan(0)
  const end = svg.indexOf('</g>', at)
  const xs = [...svg.slice(at, end).matchAll(/ d="([^"]+)"/g)].flatMap((m) =>
    [...m[1]!.matchAll(/(-?\d+(?:\.\d+)?)[ ,](-?\d+(?:\.\d+)?)/g)].map((p) => Number(p[1])),
  )
  return [Math.min(...xs), Math.max(...xs)]
}

describe('mcp music workflow', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'test', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, text, json: () => JSON.parse(text) }
  }
  const ok = async (name: string, args: Record<string, unknown>) => {
    const r = await call(name, args)
    expect(r.isError, `${name}: ${r.text}`).toBe(false)
    return r.json()
  }

  it('writes an MCP score import only to a new output file', async () => {
    const song = join(dir, 'original.gladmusic')
    const copy = join(dir, 'imported.gladmusic')
    await ok('music_create', { out: song })
    const original = readFileSync(song)
    const file = join(import.meta.dirname, '../../../e2e/fixtures/conversion-matrix/matrix.abc')
    const input = { file: song, ops: [{ op: 'importScore', file }] }
    for (const options of [{}, { force: true }, { out: song, force: true }]) {
      expect((await call('music_apply', { ...input, ...options })).isError).toBe(true)
      expect(readFileSync(song)).toEqual(original)
    }
    await ok('music_apply', { ...input, out: copy })
    expect(parseMusicFile(readFileSync(copy)).meta.title).toBe('Matrix Tune')
    expect(readFileSync(song)).toEqual(original)
  })

  it('music_check with sound gives the rendered score in figures, and an unchanged score is not rendered again', async () => {
    const song = join(dir, 'sound.gladmusic')
    await ok('music_create', { out: song, chords: 'C G', style: 'ambient' })
    expect((await ok('music_check', { file: song })).detail.sound).toBeUndefined()
    const checked = await ok('music_check', { file: song, sound: true })
    const { sound } = checked.detail
    expect(checked.detail.counts.error).toBe(0)
    // the figures are data here, not said again in the summary
    expect(checked.summary).not.toContain('LUFS')
    expect(sound.lufs).toBeLessThan(0)
    expect(sound.truePeakDb).toBeGreaterThan(sound.lufs)
    expect(sound.sections[0]).toMatchObject({ section: 'a', bars: [1, 2], from: 0 })
    // the empty melody plays nothing: no level for the whole, no entry in the section
    expect(sound.tracks).toContainEqual(['melody', null])
    const playing: [string, number][] = sound.sections[0].tracks
    expect(playing.map(([id]) => id)).not.toContain('melody')
    const heard = playing.map(([, level]) => level)
    expect(heard.length).toBeGreaterThan(1)
    expect(heard).toEqual([...heard].sort((a, b) => b - a))
    expect((await ok('music_check', { file: song, sound: true })).detail.sound).toEqual(sound)
    // the figures kept, not equal ones measured again
    const read = () => parseMusicFile(readFileSync(song))
    expect(await musicSound(read())).toBe(await musicSound(read()))
    await ok('music_apply', { file: song, ops: [{ op: 'setTrackMix', track: 'pad', mute: true }] })
    const muted = (await ok('music_check', { file: song, sound: true })).detail.sound
    expect(muted.tracks).toContainEqual(['pad', null])
  })

  it('mcp music workflow: write, harmonize, check, hear, engrave and exchange a song', async () => {
    const song = join(dir, 'tune.gladmusic')
    await ok('music_create', {
      out: song,
      title: 'Lantern Song',
      key: 'D major',
      bpm: 96,
      chords: 'D A Bm G',
      style: 'piano',
    })
    // the melody, ending on a dotted quarter, an eighth and a half note, then the words
    const q = (pitch: number, base = 4, dots?: number) => ({
      pitch,
      dur: dots ? { base, dots } : { base },
    })
    const clip = {
      format: 'gladmusic-clip',
      version: 1,
      kind: 'notes',
      events: [
        q(74),
        q(76, 8),
        q(78, 8),
        q(81, 2),
        q(76),
        q(73),
        q(69, 2),
        q(71),
        q(74),
        q(78),
        q(74),
        q(79, 4, 1),
        q(78, 8),
        q(74, 2),
      ],
    }
    const applied = await ok('music_apply', {
      file: song,
      ops: [
        { op: 'paste', section: 'a', bar: 1, track: 'melody', clip },
        { op: 'addLyricVersion', lang: 'en' },
        {
          op: 'setLyrics',
          section: 'a',
          bar: 1,
          track: 'melody',
          text: 'Here we go a-gain to-day, sing a-long the hap-py way',
        },
      ],
    })
    expect(applied.detail.check.errors).toBe(0)
    const read = await ok('music_read', { file: song })
    expect(read.detail.text).toContain('D major')

    const harmony = await ok('music_harmonize', { file: song, section: 'a' })
    expect(harmony.detail.chords.map((c: { symbol: string }) => c.symbol).slice(0, 1)).toEqual([
      'D',
    ])
    const check = await ok('music_check', { file: song })
    expect(check.detail.counts.error).toBe(0)

    const wav = await ok('music_render', { file: song, out: join(dir, 'tune.wav'), end: 2 })
    expect(wav.detail.silent).toBe(false)
    expect(readFileSync(join(dir, 'tune.wav')).subarray(0, 4).toString()).toBe('RIFF')

    // the score: key signature after the clef, the dot, the stems on their heads, the words
    await ok('music_render', { file: song, out: join(dir, 'tune.svg'), no_accompaniment: true })
    const svg = readFileSync(join(dir, 'tune.svg'), 'utf8')
    const clef = xRange(svg, 'vf-clef')
    const key = xRange(svg, 'vf-keysignature')
    expect(key[0]).toBeGreaterThan(clef[1])
    const heads = [...svg.matchAll(/class="vf-notehead"[^>]*>((?:<path[^>]*\/>)+)<\/g>/g)]
    // one notehead group holds its head and the augmentation dot
    expect(heads.filter((h) => h[1]!.match(/music-glyph/g)!.length === 2)).toHaveLength(1)
    for (const m of svg.matchAll(
      /class="vf-stavenote"[^>]*><g class="vf-stem"[^>]*><path[^>]* d="M([\d.]+) [^"]*"\/><\/g><g class="vf-notehead"[^>]*><path[^>]* d="M([\d.]+)/g,
    ))
      // a stem stands on its notehead's left or right edge, never beside it
      expect(Math.abs(Number(m[1]) - Number(m[2]))).toBeLessThan(16)
    for (const word of ['Here', 'gain', 'hap', 'py', 'way'])
      expect(svg).toContain(`>${word}</text>`)
    expect(svg).toContain('>-</text>')
    const pdf = await ok('music_render', { file: song, out: join(dir, 'tune.pdf') })
    expect(pdf.detail.pages).toBe(1)
    const { pdfToText } = await import('@gladoffice/file-parse')
    const text = await pdfToText(new Uint8Array(readFileSync(join(dir, 'tune.pdf'))))
    expect(text).toContain('Lantern Song')
    expect(text).toContain('hap')

    // interchange: out and back with the notes and the words
    for (const to of ['musicxml', 'mid', 'abc']) {
      await ok('convert', { file: song, to })
      const back = join(dir, `back-${to}.gladmusic`)
      await ok('convert', { file: join(dir, `tune.${to}`), to: 'gladmusic', out: back })
      const again = await ok('music_read', { file: back })
      expect(again.detail.bars).toBeGreaterThanOrEqual(4)
      if (to !== 'mid') expect(again.detail.text).toContain('hap')
    }
  })

  it('mcp convert reports what a music conversion dropped in detail.report and a music_deviations warning', async () => {
    const abc = join(dir, 'two-tunes.abc')
    // the second tune is dropped: an ABC import takes one tune
    writeFileSync(abc, 'X:1\nT:One\nK:C\nC D E F |\n\nX:2\nT:Two\nK:G\nG A B c |\n')
    const lossy = await ok('convert', { file: abc, to: 'gladmusic' })
    expect(lossy.detail.report).toContainEqual(
      expect.objectContaining({ kind: 'dropped', what: expect.stringMatching(/1 more tune/) }),
    )
    expect(lossy.detail.deviations).toBe(lossy.detail.report.length)
    expect(lossy.warnings).toContainEqual(expect.objectContaining({ code: 'music_deviations' }))
  })

  it('mcp music library: a classical piece names its composer and its corrected key', async () => {
    const found = await ok('music_library_search', { query: 'moonlight', limit: 5 })
    const moonlight = found.detail.pieces.find(
      (p: { id: string }) => p.id === 'classical-beethoven-moonlight-1',
    )
    expect(moonlight).toBeDefined()
    expect(moonlight.key).toMatch(/C# minor|C♯ minor/)
    const out = join(dir, 'moonlight.gladmusic')
    await ok('music_library_open', { id: 'classical-beethoven-moonlight-1', out })
    const doc = parseMusicFile(readFileSync(out))
    expect(JSON.stringify(doc.meta)).not.toMatch(/GPT|Astra|xhigh|Claude|Opus|Sonnet/i)
    const read = await ok('music_read', { file: out })
    expect(read.detail.key).toBe('C# minor')
    // a piece of the last classical shard folder is found and opened the same way
    const library = join(import.meta.dirname, '..', '..', 'music-library', 'library')
    const shards = JSON.parse(readFileSync(join(library, 'catalog.json'), 'utf8')).shards
    const last = shards.filter((s: { collection: string }) => s.collection === 'classical').at(-1)
    const piece = JSON.parse(readFileSync(join(library, last.path, 'catalog.json'), 'utf8'))
      .pieces[0]
    const hit = await ok('music_library_search', { query: piece.name, limit: 50 })
    expect(hit.detail.pieces.map((p: { id: string }) => p.id)).toContain(piece.id)
    const other = join(dir, 'other.gladmusic')
    await ok('music_library_open', { id: piece.id, out: other })
    expect(parseMusicFile(readFileSync(other)).meta.title).toBe(piece.name)
  })

  it('mcp music_conform plans and applies over the protocol', async () => {
    const song = join(dir, 'cue.gladmusic')
    await ok('music_create', { out: song })
    const anchors = [
      { t: 1.5, role: 'hit' },
      { t: 2.1, role: 'hit' },
      { t: 3, role: 'hit' },
      { t: 4.67, role: 'stop', silenceBefore: 0.4 },
    ]
    const plan = await ok('music_conform', { file: song, anchors })
    expect(plan.detail.tempo).toBe(100)
    expect(plan.detail.anchors.every((a: { errorMs: number }) => Math.abs(a.errorMs) <= 0.1)).toBe(
      true,
    )
    await ok('music_conform', { file: song, anchors, apply: true })
    const read = await ok('music_read', { file: song, timeline: true })
    const starts = read.detail.timeline.bars.map((b: { start: number }) => b.start)
    expect(starts.some((s: number) => Math.abs(s - 4.67) < 1e-6)).toBe(true)
    const quiet = await ok('music_apply', {
      file: song,
      ops: [{ op: 'setMeta', title: 'Cue' }],
      quiet: true,
    })
    expect(quiet.detail.applied).toEqual({ setMeta: 1 })
    const wav = await ok('music_render', { file: song, out: join(dir, 'cue.wav') })
    expect(Math.abs(wav.detail.seconds - read.detail.timeline.end)).toBeLessThan(0.001)
  }, 120_000)
})
