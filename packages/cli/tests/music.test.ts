// SPDX-License-Identifier: Apache-2.0
// The music domain of the CLI (docs/spec/music.md, Command line and MCP).
import { existsSync, linkSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  type PDFRawStream,
  decodePDFRawStream,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  exportAbc,
  exportMusicXml,
  importMusicXml,
  newScore,
  parseMusicFile,
  serializeText,
} from '@gladoffice/music-core'
import { readWav } from '@gladoffice/audio-core/wav'
import { scoreText } from '@gladoffice/music-core/score-text'
import { musicSoundText, renderMusic } from '../src/formats/music'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

/** An MP3's frames after its ID3v2 tag (the song's metadata) */
const afterId3 = (b: Uint8Array) =>
  b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33
    ? b.subarray(10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!))
    : b
const q = (pitch: number) => ({ pitch, dur: { base: 4 } })
/** Twinkle's first two bars as a notes clip */
const TWINKLE = {
  format: 'gladmusic-clip',
  version: 1,
  kind: 'notes',
  events: [60, 60, 67, 67, 69, 69].map(q).concat([{ pitch: 67, dur: { base: 2 } }]),
}

/** Twinkle's first two bars as ABC notation */
const TWINKLE_ABC = 'X:1\nT:Twinkle\nM:4/4\nL:1/4\nQ:1/4=100\nK:C\nC C G G | A A G2 |\n'

it('music check --sound prints the figures as lines', async () => {
  const dir = tempDir()
  await song(dir, 'song.gladmusic', ['--chords', 'C', '--style', 'ambient'])
  const r = await run(['music', 'check', 'song.gladmusic', '--sound'], { cwd: dir, env })
  expect(r.code, r.stdout).toBe(0)
  expect(r.stdout).toMatch(/^sound: -[\d.]+ LUFS, true peak -[\d.]+ dBTP, [\d.]+ s$/m)
  expect(r.stdout).toMatch(/^tracks, LU against the mix: .*melody not heard/m)
  expect(r.stdout).toMatch(/^a, bars 1-1, 0-[\d.]+ s: -[\d.]+ LUFS, \w+ -?[\d.]+/m)
})

it('music check --sound calls a section without a whole loudness block too short, not unheard', () => {
  const section = { section: 'a', bars: [1, 1] as [number, number], from: 0, lufs: null }
  const text = musicSoundText({
    seconds: 2.4,
    lufs: -20,
    truePeakDb: -6,
    tracks: [
      ['lead', 0],
      ['pad', null],
    ],
    sections: [
      { ...section, to: 0.4, tracks: [['lead', null]] },
      { ...section, to: 2, tracks: [['pad', null]] },
      { ...section, to: 0.44, lufs: -20, tracks: [['low', null]] },
    ],
  })
  expect(text).toContain('0-0.4 s: - LUFS, lead too short')
  expect(text).toContain('0-2 s: - LUFS, pad not heard')
  // the section was measured: the track is silent in it
  expect(text).toContain('0-0.44 s: -20 LUFS, low not heard')
})

async function song(dir: string, name = 'song.gladmusic', extra: string[] = []) {
  const r = await cli(['music', 'create', '--out', name, ...extra], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, name)
}

function writeOps(dir: string, ops: unknown[], name = 'ops.json') {
  const path = join(dir, name)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

/** The RIFF data chunk's 16-bit samples: the peak, 0 to 1 */
function wavPeak(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let peak = 0
  for (let at = 44; at + 1 < bytes.length; at += 2)
    peak = Math.max(peak, Math.abs(view.getInt16(at, true)) / 32768)
  return peak
}

/**
 * The text of each glyph a PDF's pages show from their composite fonts, in drawing order,
 * read through each font's ToUnicode map (a check of glyph order, which text extraction may
 * put back into logical order)
 */
async function shownGlyphText(bytes: Uint8Array): Promise<string[]> {
  const pdf = await PDFDocument.load(bytes)
  const streamText = (stream: unknown) =>
    new TextDecoder('latin1').decode(decodePDFRawStream(stream as PDFRawStream).decode())
  const glyphs: string[] = []
  for (const page of pdf.getPages()) {
    const fonts = page.node.Resources()!.lookup(PDFName.of('Font'), PDFDict)
    const maps = new Map<string, Map<string, string>>()
    for (const [name, ref] of fonts.entries()) {
      const font = pdf.context.lookup(ref, PDFDict)
      const toUnicode = font.lookup(PDFName.of('ToUnicode'))
      if (font.get(PDFName.of('Subtype'))?.toString() !== '/Type0' || !toUnicode) continue
      const map = new Map<string, string>()
      const hex = (h: string) =>
        String.fromCodePoint(
          ...(h.match(/..../g) ?? []).map((u) => parseInt(u, 16)).filter((u) => u < 0xd800),
        )
      const cmap = streamText(toUnicode)
      for (const [, cid, text] of cmap.matchAll(/<([0-9a-f]{4})>\s*<([0-9a-f]+)>/gi))
        map.set(cid!.toLowerCase(), hex(text!))
      maps.set(name.toString(), map)
    }
    const contents = page.node.Contents()!
    const streams = contents instanceof PDFArray ? contents.asArray() : [contents]
    const ops = streams.map((s) => streamText(pdf.context.lookup(s) ?? s)).join('\n')
    let map: Map<string, string> | undefined
    for (const [, font, shown] of ops.matchAll(
      /(\/\S+)\s+[\d.]+\s+Tf|(\[[^\]]*\]\s*TJ|<[0-9a-f]*>\s*Tj)/gi,
    )) {
      if (font) map = maps.get(font)
      else if (map)
        for (const [h] of shown!.matchAll(/<[0-9a-f]*>/gi))
          for (const cid of h.slice(1, -1).match(/..../g) ?? [])
            glyphs.push(map.get(cid.toLowerCase()) ?? '?')
    }
  }
  return glyphs
}

describe('music command', () => {
  it('music create writes the starter song, which renders to sound', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const doc = parseMusicFile(readFileSync(path))
    expect(doc.sections[0]!.bars.map((b) => b.chords![0]!.symbol)).toEqual([
      'C',
      'G',
      'Am',
      'F',
      'C',
      'G',
      'Am',
      'F',
    ])
    expect(doc.tracks.map((t) => t.id)).toEqual([
      'melody',
      'pad',
      'arp',
      'bass',
      'kick',
      'snare',
      'hat',
    ])
    const r = await cli(['music', 'render', path, '--out', 'song.wav', '--end', '4'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(wavPeak(readFileSync(join(dir, 'song.wav')))).toBeGreaterThan(0.05)
  })

  it('music create takes key, tempo, meter, chords and style', async () => {
    const dir = tempDir()
    const path = await song(dir, 'waltz.gladmusic', [
      '--title',
      'Waltz',
      '--key',
      'D major',
      '--bpm',
      '84',
      '--meter',
      '3/4',
      '--chords',
      'D | A7 | Bm G | D',
      '--style',
      'ballad',
    ])
    const doc = parseMusicFile(readFileSync(path))
    expect(doc.meta.title).toBe('Waltz')
    expect(doc.global).toMatchObject({ bpm: 84, key: 'D major', timeSig: [3, 4] })
    expect(doc.sections[0]!.bars.map((b) => b.chords)).toEqual([
      [{ beat: 1, symbol: 'D' }],
      [{ beat: 1, symbol: 'A7' }],
      [
        { beat: 1, symbol: 'Bm' },
        { beat: 2, symbol: 'G' },
      ],
      [{ beat: 1, symbol: 'D' }],
    ])
    // the ballad has no hi-hat and a piano
    expect(doc.tracks.some((t) => t.id === 'hat')).toBe(false)
    expect(doc.tracks.find((t) => t.id === 'melody')!.instrument.preset).toBe('piano')
    const ambient = parseMusicFile(
      readFileSync(
        await song(dir, 'calm.gladmusic', ['--style', 'ambient', '--chords', 'Am F C G']),
      ),
    )
    expect(ambient.tracks.some((t) => t.role === 'drums')).toBe(false)
    // without --chords, the starter's progression in the key
    const minor = parseMusicFile(
      readFileSync(await song(dir, 'minor.gladmusic', ['--key', 'A minor'])),
    )
    expect(minor.sections[0]!.bars.slice(0, 4).map((b) => b.chords![0]!.symbol)).toEqual([
      'Am',
      'F',
      'C',
      'G',
    ])
    expect(ambient.sections[0]!.bars).toHaveLength(4)
  })

  it('music create refuses an unknown key, chord, meter or style', async () => {
    const dir = tempDir()
    for (const bad of [
      ['--key', 'H major'],
      ['--chords', 'C Xyz9'],
      ['--meter', '4/5'],
      ['--style', 'polka'],
    ]) {
      const r = await cli(['music', 'create', '--out', 'x.gladmusic', ...bad], dir)
      expect(r.code, bad.join(' ')).toBe(1)
      expect(r.json().code).toBe('invalid_argument')
    }
    expect(existsSync(join(dir, 'x.gladmusic'))).toBe(false)
  })

  it('music read gives the summary and the score text the in-app AI reads', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const r = await cli(['music', 'read', path], dir)
    expect(r.code).toBe(0)
    const ok = r.json()
    expect(ok.summary).toContain('song.gladmusic')
    expect(ok.summary).toMatch(/", 100 BPM, C major, 4\/4/)
    expect(ok.detail.text).toBe(scoreText(parseMusicFile(readFileSync(path))))
    expect(ok.detail).toMatchObject({ sections: 1, bars: 8, tracks: 7, issues: 0 })
    const human = await run(['music', 'read', path, '--section', 'a'], { cwd: dir, env })
    expect(human.stdout).toMatch(/^ {2}bar 1 \| C$/m)
    const missing = await cli(['music', 'read', path, '--section', 'zz'], dir)
    expect(missing.json().code).toBe('target_not_found')
  })

  it('imports a given score file through music apply', async () => {
    const dir = tempDir()
    const path = await song(dir)
    writeFileSync(join(dir, 'tune.abc'), TWINKLE_ABC)
    const ops = writeOps(dir, [{ op: 'importScore', file: 'tune.abc' }])
    const args = ['music', 'apply', path, '--ops', ops]
    const original = readFileSync(path)
    expect((await cli(args, dir)).code).not.toBe(0)
    expect(readFileSync(path)).toEqual(original)
    expect((await cli([...args, '--dry-run'], dir)).code).toBe(0)
    const out = join(dir, 'copy.gladmusic')
    expect((await cli([...args, '--out', out], dir)).code).toBe(0)
    expect(readFileSync(path)).toEqual(original)
    expect(parseMusicFile(readFileSync(out)).meta.title).toBe('Twinkle')
    const result = await cli(['music', 'apply', path, '--ops', ops, '--force'], dir)
    expect(result.code, result.stdout).toBe(0)
    expect(parseMusicFile(readFileSync(path)).meta.title).toBe('Twinkle')
    for (const [fixture, title] of [
      ['e2e/fixtures/conversion-matrix/matrix.mid', 'matrix'],
      ['packages/music-core/tests/fixtures/musicxml/events.musicxml', 'Feature study'],
    ] as const) {
      writeOps(dir, [{ op: 'importScore', file: join(import.meta.dirname, '../../..', fixture) }])
      const imported = await cli(['music', 'apply', path, '--ops', ops, '--force'], dir)
      expect(imported.code, imported.stdout).toBe(0)
      expect(parseMusicFile(readFileSync(path)).meta.title).toBe(title)
    }
    const before = readFileSync(path)
    writeFileSync(join(dir, 'bad.mid'), 'invalid')
    writeOps(dir, [{ op: 'importScore', file: 'bad.mid' }])
    const invalid = await cli(['music', 'apply', path, '--ops', ops, '--force'], dir)
    expect(invalid.code).not.toBe(0)
    expect(readFileSync(path)).toEqual(before)
  })

  it('rejects mixed import batches before best-effort retries or score reads', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const before = readFileSync(path)
    writeFileSync(join(dir, 'tune.abc'), TWINKLE_ABC)
    const ops = writeOps(dir, [
      { op: 'setMeta', title: 9 },
      { op: 'import_score', file: 'tune.abc' },
    ])
    const args = ['--ops', ops, '--mode', 'best-effort', '--force']
    for (const file of [path, 'missing.gladmusic']) {
      const result = await cli(['music', 'apply', file, ...args], dir)
      expect(result.code).not.toBe(0)
      expect(result.json().message).toContain('alone')
    }
    expect(readFileSync(path)).toEqual(before)
  })

  it('music apply runs every op group in one atomic batch', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const ops = writeOps(dir, [
      { op: 'paste', section: 'a', bar: 1, clip: TWINKLE },
      { op: 'addLyricVersion', lang: 'en' },
      { op: 'setLyrics', section: 'a', bar: 1, text: 'Twin-kle twin-kle lit-tle star' },
      { op: 'setExpression', section: 'a', bar: 1, note: 1, dyn: 'mf' },
      { op: 'harmonize', section: 'a', bar: 1, toBar: 2 },
      { op: 'transpose', section: 'a', steps: 1 },
      { op: 'addBar', section: 'a' },
      { op: 'addTrack', role: 'bass', name: 'Bass 2' },
      { op: 'freezeTrack', track: 'arp' },
      { op: 'setTrackName', track: 'arp', name: 'Harp' },
      { op: 'setTrackMix', track: 'pad', gainDb: -18 },
      { op: 'setMaster', compression: 0.5 },
      { op: 'setMeta', title: 'Twinkle', authors: [{ name: 'Trad.', role: 'composer' }] },
    ])
    const dry = await cli(['music', 'apply', path, '--ops', ops, '--dry-run'], dir)
    expect(dry.code, dry.stdout).toBe(0)
    expect(parseMusicFile(readFileSync(path)).meta.title).not.toBe('Twinkle')
    const r = await cli(['music', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ ops: 13, check: { errors: 0 } })
    expect(r.json().detail.records).toHaveLength(13)
    const doc = parseMusicFile(readFileSync(path))
    expect(doc.meta).toMatchObject({
      title: 'Twinkle',
      authors: [{ name: 'Trad.', role: 'composer' }],
    })
    expect(doc.sections[0]!.bars).toHaveLength(9)
    expect(doc.tracks.find((t) => t.id === 'arp')).toMatchObject({ kind: 'notes', name: 'Harp' })
    expect(doc.sections[0]!.bars[0]!.notes.melody![0]!.lyric).toEqual([
      { text: 'Twin', version: 'en', syllabic: 'begin' },
    ])
  })

  it('music apply rejects an op with its index, reason and usage and writes nothing', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const before = readFileSync(path, 'utf8')
    const bad = writeOps(dir, [
      { op: 'setMeta', title: 'Changed' },
      { op: 'setNote', section: 'a', bar: 99, note: 1, pitch: 'C5' },
    ])
    const r = await cli(['music', 'apply', path, '--ops', bad], dir)
    expect(r.code).toBe(1)
    const err = r.json()
    expect(err.code).toBe('out_of_range')
    expect(err.message).toMatch(/^op 1 \(setNote\) rejected: bar 99 out of range \(1-8\)/)
    expect(err.detail.failures[0]).toMatchObject({ index: 1, op: 'setNote', valid_range: [1, 8] })
    expect(err.detail.batch).toEqual({ total: 2, applied: 0, failed: 1, skipped: 1 })
    expect(err.suggestion).toContain('--mode best-effort')
    const typo = await cli(
      ['music', 'apply', path, '--ops', writeOps(dir, [{ op: 'set_nott' }])],
      dir,
    )
    expect(typo.json()).toMatchObject({ code: 'unknown_op' })
    expect(typo.json().detail.failures[0].did_you_mean).toBe('setNote')
    const field = await cli(
      ['music', 'apply', path, '--ops', writeOps(dir, [{ op: 'setGlobal', bpm: 'fast' }])],
      dir,
    )
    expect(field.json().code).toBe('op_rejected')
    expect(field.json().detail.failures[0].usage).toMatch(/^Usage: setGlobal /)
    expect(readFileSync(path, 'utf8')).toBe(before)
  })

  it('music apply leaves a newer minor version file as it is and writes the result with --out', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const file = JSON.parse(readFileSync(path, 'utf8'))
    file.minor = 9
    file.sections[0].bars[0].glow = 'C4/4'
    writeFileSync(path, JSON.stringify(file, null, 2))
    const before = readFileSync(path, 'utf8')
    const ops = writeOps(dir, [{ op: 'setGlobal', bpm: 90 }])
    expect((await cli(['music', 'check', path], dir)).json().detail.counts.error).toBe(0)
    const refused = await cli(['music', 'apply', path, '--ops', ops], dir)
    expect(refused.code).not.toBe(0)
    expect(refused.stdout).toContain('made by a newer GladOffice')
    // nor through a link that leads to it
    symlinkSync(path, join(dir, 'link.gladmusic'))
    const through = ['music', 'apply', path, '--ops', ops, '--out', 'link.gladmusic', '--force']
    const linked = await cli(through, dir)
    expect(linked.code).not.toBe(0)
    expect(linked.stdout).toContain('made by a newer GladOffice')
    expect(readFileSync(path, 'utf8')).toBe(before)
    const copy = await cli(['music', 'apply', path, '--ops', ops, '--out', 'copy.gladmusic'], dir)
    expect(copy.code, copy.stdout).toBe(0)
    const written = JSON.parse(readFileSync(join(dir, 'copy.gladmusic'), 'utf8'))
    expect(written.minor).toBeUndefined()
    expect(written.global.bpm).toBe(90)
    expect(written.sections[0].bars[0].glow).toBeUndefined()
  })

  it('music apply refuses a bar change that would leave an unreadable score (the read-back stays a safety net)', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const setup = writeOps(dir, [
      { op: 'setBar', section: 'a', bar: 2, tempoAt: [{ at: 144, bpm: 90 }] },
    ])
    expect((await cli(['music', 'apply', path, '--ops', setup], dir)).code).toBe(0)
    const before = readFileSync(path, 'utf8')
    // the bar change would leave tick 144 in a 96-tick bar: it is refused, in best-effort
    // too, and nothing is written
    const ops = writeOps(dir, [
      { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4] },
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 1, toBar: 1 },
    ])
    const r = await cli(['music', 'apply', path, '--ops', ops, '--mode', 'best-effort'], dir)
    expect(r.stdout).toContain("would lie past the bar's new length")
    if (r.code === 0) expect(parseMusicFile(readFileSync(path))).toBeTruthy()
    else expect(readFileSync(path, 'utf8')).toBe(before)
  })

  it('music apply stretches the rhythm and scales the written tempos', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const before = parseMusicFile(readFileSync(path))
    const bars = before.sections[0]!.bars.length
    const bpm = before.global.bpm
    const ops = writeOps(dir, [
      { op: 'setBar', section: 'a', bar: 2, tempo: 60 },
      { op: 'setGlobal', bpm: bpm + 20 },
      { op: 'stretchRhythm', factor: 2 },
    ])
    const r = await cli(['music', 'apply', path, '--ops', ops], dir)
    expect(r.code, r.stdout).toBe(0)
    const after = parseMusicFile(readFileSync(path))
    expect(after.global.bpm).toBe(bpm + 20)
    expect(after.sections[0]!.bars).toHaveLength(bars * 2)
    // bar 2 now starts at bar 3, its tempo scaled with the song's
    expect(after.sections[0]!.bars[2]!.tempo).toBe(Math.round((60 * (bpm + 20)) / bpm))
    const halve = writeOps(dir, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 },
    ])
    const back = await cli(['music', 'apply', path, '--ops', halve], dir)
    expect(back.code, back.stdout).toBe(0)
    expect(parseMusicFile(readFileSync(path)).sections[0]!.bars).toHaveLength(bars * 2 - 1)
  })

  it('music check lists the checker findings', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const clean = await cli(['music', 'check', path], dir)
    expect(clean.json().detail.counts).toEqual({ error: 0, warning: 0, info: 0 })
    const doc = parseMusicFile(readFileSync(path))
    doc.sections[0]!.bars[2]!.chords = [{ beat: 1, symbol: 'Qzz' }]
    writeFileSync(path, serializeText(doc))
    const r = await cli(['music', 'check', path], dir)
    expect(r.code).toBe(0)
    const issue = r.json().detail.issues[0]
    expect(issue).toMatchObject({ code: 'unknown-chord', level: 'error', path: 'section a bar 3' })
    expect(r.json().detail.checks).toContain('bar-overfull')
    writeFileSync(path, '{"format":"gladmusic"')
    const broken = await cli(['music', 'check', path], dir)
    expect(broken.json().detail.issues[0]).toMatchObject({ code: 'parse', level: 'error' })
  })

  it('music render writes a non-silent WAV and an MP3', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const wav = await cli(
      ['music', 'render', path, '--out', 'a.wav', '--bits', '24', '--end', '3'],
      dir,
    )
    expect(wav.code, wav.stdout).toBe(0)
    expect(wav.json().detail).toMatchObject({ format: 'wav', bits: 24, sampleRate: 44100 })
    expect(wav.json().detail.peakDb).toBeGreaterThan(-30)
    const bytes = readFileSync(join(dir, 'a.wav'))
    expect(bytes.subarray(0, 4).toString()).toBe('RIFF')
    expect(bytes.readUInt16LE(34)).toBe(24)
    const mp3 = await cli(['music', 'render', path, '--out', 'a.mp3', '--end', '3'], dir)
    expect(mp3.code, mp3.stdout).toBe(0)
    const tagged = readFileSync(join(dir, 'a.mp3'))
    // the song's title in an ID3v2.4 tag first (interchange.md, Song metadata)
    expect(tagged.subarray(0, 4).toString('latin1')).toBe('ID3\x04')
    expect(tagged.includes('TIT2')).toBe(true)
    const m = afterId3(tagged)
    // an MPEG audio frame sync
    expect(m[0]).toBe(0xff)
    expect(m[1]! & 0xe0).toBe(0xe0)
    expect(m.length).toBeGreaterThan(20_000)
  })

  it('music render writes M4A (AAC-LC) with the bundled encoder, without a browser', async () => {
    // docs/spec/music/interchange.md, M4A: the app's own M4A, by the same fdk-aac encoder
    const dir = tempDir()
    const path = await song(dir)
    const r = await cli(['music', 'render', path, '--out', 'a.m4a', '--end', '2'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ format: 'm4a', bitrate: 192, sampleRate: 44100 })
    expect(r.json().detail.peakDb).toBeGreaterThan(-30)
    const bytes = readFileSync(join(dir, 'a.m4a'))
    expect(bytes.subarray(4, 8).toString()).toBe('ftyp')
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const track = (await input.getPrimaryAudioTrack())!
    expect((await track.getDecoderConfig())?.codec).toBe('mp4a.40.2')
    expect(await track.getSampleRate()).toBe(44100)
    expect(await track.getNumberOfChannels()).toBe(2)
    expect(await track.computeDuration()).toBeGreaterThanOrEqual(2)
    expect(await track.computeDuration()).toBeLessThan(2 + 1024 / 44100)
    input.dispose()
  })

  it('music render MP3 takes the given bitrate', async () => {
    const dir = tempDir()
    const doc = parseMusicFile(readFileSync(await song(dir)))
    const rendered = await renderMusic(doc, 'mp3', { end: 2, kbps: 128 })
    const { detail } = rendered
    const bytes = afterId3(rendered.bytes)
    expect(detail).toMatchObject({ format: 'mp3', bitrate: 128 })
    // the first frame's header: MPEG-1 layer III, bitrate index 9 (128 kbit/s)
    expect(bytes[0]).toBe(0xff)
    expect(bytes[1]! & 0xfe).toBe(0xfa)
    expect(bytes[2]! >> 4).toBe(9)
  })

  it('music render refuses ogg with the reason', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const r = await cli(['music', 'render', path, '--out', 'x.ogg'], dir)
    expect(r.code).toBe(1)
    expect(r.json().code).toBe('unsupported')
    expect(r.json().message).toMatch(/WebCodecs/)
    expect(existsSync(join(dir, 'x.ogg'))).toBe(false)
  })

  it('music render --stems writes a file per track, and together they are the mix', async () => {
    const dir = tempDir()
    const path = join(dir, 'song.gladmusic')
    const doc = newScore()
    // the starter song differs each time: low enough that no mix of it clips in the file
    Object.assign(doc.master, { compression: 0, limiter: false, gainDb: -12 })
    doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 2)
    writeFileSync(path, serializeText(doc))
    const render = async (out: string, ...more: string[]) => {
      const r = await cli(['music', 'render', path, '--out', out, '--bits', '24', ...more], dir)
      expect(r.code, r.stdout).toBe(0)
      return r.json().detail
    }
    const { files, seconds, gainDb } = await render('stems/song.wav', '--stems')
    const mix = await render('mix.wav')
    expect([seconds, gainDb]).toEqual([mix.seconds, 0])
    expect(files.length).toBeGreaterThan(2)
    expect(basename(files[0])).toMatch(/^song 01 .+\.wav$/)
    const samples = (file: string) => readWav(readFileSync(file)).channels
    const whole = samples(join(dir, 'mix.wav'))
    const sum = whole.map((channel) => new Float32Array(channel.length))
    for (const file of files)
      samples(file).forEach((channel, c) => {
        expect(channel.length).toBe(sum[c]!.length)
        channel.forEach((x, i) => (sum[c]![i] = sum[c]![i]! + x))
      })
    let most = 0
    whole.forEach((channel, c) =>
      channel.forEach((x, i) => (most = Math.max(most, Math.abs(x - sum[c]![i]!)))),
    )
    // each file is rounded to 24 bits: half a step a stem
    expect(most).toBeLessThan((files.length + 1) / 2 ** 23)
  }, 120_000)

  it('music render --stems leaves muted tracks out, or not, and refuses a part of the song', async () => {
    const dir = tempDir()
    const path = join(dir, 'song.gladmusic')
    const doc = newScore()
    doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 1)
    doc.tracks[1]!.mix.mute = true
    writeFileSync(path, serializeText(doc))
    const render = (...more: string[]) =>
      cli(['music', 'render', path, '--out', 'a.flac', '--stems', '--force', ...more], dir)
    const without = await render()
    expect(without.code, without.stdout).toBe(0)
    expect(without.json().detail.leftOut).toContain(doc.tracks[1]!.name)
    const all = await render('--include-muted')
    expect(all.json().detail.files.length).toBe(without.json().detail.files.length + 1)
    // fewer stems over the same name: the files of the longer render are named, and kept
    const again = await render()
    const written = again.json().detail.files.map((file: string) => basename(file))
    const left = all
      .json()
      .detail.files.map((file: string) => basename(file))
      .filter((file: string) => !written.includes(file))
    expect(left.length).toBeGreaterThan(0)
    const stale = again.json().warnings.find((w: { code: string }) => w.code === 'stale_stems')
    for (const file of left) {
      expect(stale.message).toContain(file)
      expect(existsSync(join(dir, file))).toBe(true)
    }
    const alone = await cli(
      ['music', 'render', path, '--out', 'b.wav', '--include-muted', '--force'],
      dir,
    )
    expect(alone.code).toBe(1)
    expect(alone.json().message).toContain('--stems')
    expect(existsSync(join(dir, 'b.wav'))).toBe(false)
    for (const more of [
      ['--end', '1'],
      ['--format', 'pdf'],
    ]) {
      const refused = await render(...more)
      expect(refused.code).toBe(1)
      expect(refused.json().code).toBe('invalid_argument')
    }
  }, 120_000)

  it('music render --stems writes stems too loud for their files at one lower level and says so', async () => {
    const dir = tempDir()
    const path = join(dir, 'song.gladmusic')
    const doc = newScore()
    doc.sections[0]!.bars = doc.sections[0]!.bars.slice(0, 1)
    Object.assign(doc.master, { driveDb: 24, gainDb: 12 })
    writeFileSync(path, serializeText(doc))
    const r = await cli(['music', 'render', path, '--out', 'a.wav', '--stems'], dir)
    expect(r.code, r.stdout).toBe(0)
    const { detail, warnings } = r.json()
    expect(detail.gainDb).toBeLessThan(0)
    expect(warnings).toContainEqual(expect.objectContaining({ code: 'stems_lowered' }))
    const peaks = detail.files.map((file: string) =>
      readWav(readFileSync(file))
        .channels.flatMap((channel) => [...channel])
        .reduce((most, x) => Math.max(most, Math.abs(x)), 0),
    )
    expect(Math.max(...peaks)).toBeCloseTo(1, 3)
  }, 120_000)

  it('review r11: music render never writes over its own score, however the path is spelt', async () => {
    const dir = tempDir()
    const path = await song(dir, 'song.gladmusic', ['--title', 'Lantern Waltz'])
    const before = readFileSync(path)
    for (const out of [path, 'song.gladmusic', './song.gladmusic']) {
      const r = await cli(
        ['music', 'render', path, '--format', 'wav', '--out', out, '--force', '--end', '1'],
        dir,
      )
      expect(r.code).not.toBe(0)
      expect(Buffer.compare(readFileSync(path), before)).toBe(0)
    }
    // review r12: by file identity, so another name of the same file (a hard link here, a
    // case-only spelling on a case-insensitive volume) is the score too
    const hard = join(dir, 'other.gladmusic')
    linkSync(path, hard)
    const r = await cli(
      ['music', 'render', path, '--format', 'wav', '--out', hard, '--force', '--end', '1'],
      dir,
    )
    expect(r.code).not.toBe(0)
    expect(Buffer.compare(readFileSync(path), before)).toBe(0)
  })

  it('music render writes FLAC, a PDF score and an SVG score', async () => {
    const dir = tempDir()
    const path = await song(dir, 'song.gladmusic', ['--title', 'Lantern Waltz'])
    const flac = await cli(['music', 'render', path, '--out', 'a.flac', '--end', '2'], dir)
    expect(flac.code, flac.stdout).toBe(0)
    expect(flac.json().detail).toMatchObject({ format: 'flac', bits: 24, sampleRate: 44100 })
    const f = readFileSync(join(dir, 'a.flac'))
    expect(f.subarray(0, 4).toString('latin1')).toBe('fLaC')
    // STREAMINFO: 44.1 kHz, stereo, 24-bit
    expect([(f[18]! << 12) | (f[19]! << 4) | (f[20]! >> 4), ((f[20]! >> 1) & 7) + 1]).toEqual([
      44_100, 2,
    ])
    expect((((f[20]! & 1) << 4) | (f[21]! >> 4)) + 1).toBe(24)

    const pdf = await cli(['music', 'render', path, '--out', 'score.pdf'], dir)
    expect(pdf.code, pdf.stdout).toBe(0)
    expect(pdf.json().detail).toMatchObject({ format: 'pdf', accompaniment: true })
    expect(pdf.json().detail.pages).toBeGreaterThan(0)
    const bytes = readFileSync(join(dir, 'score.pdf'))
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const { pdfToText } = await import('@gladoffice/file-parse')
    expect(await pdfToText(new Uint8Array(bytes))).toContain('Lantern Waltz')

    const svg = await cli(
      ['music', 'render', path, '--out', 'score.svg', '--no-accompaniment'],
      dir,
    )
    expect(svg.code, svg.stdout).toBe(0)
    expect(svg.json().detail).toMatchObject({ format: 'svg', accompaniment: false })
    const text = readFileSync(join(dir, 'score.svg'), 'utf8')
    expect(text).toMatch(/^<\?xml[^>]*>\n<svg /)
    expect(text).toContain('class="music-glyph"')
    expect(text).toContain('Lantern Waltz')
  })

  it('music render PDF keeps Hebrew and Arabic lyrics as shaped text in the GladOffice fonts', async () => {
    const dir = tempDir()
    const doc = newScore('RTL lyrics')
    for (const bar of doc.sections[0]!.bars)
      bar.notes.melody = [0, 1, 2, 3].map(() => ({ pitch: 67, dur: { base: 4 as const } }))
    const words: [string, ('begin' | 'end')?][] = [
      ['יום'],
      ['הו', 'begin'],
      ['לדת', 'end'],
      ['שמח,'],
      ['س', 'begin'],
      ['نة', 'end'],
      ['حلوة'],
      ['جميل'],
    ]
    const sung = doc.sections[0]!.bars.flatMap((b) => b.notes.melody!)
    words.forEach(([text, syllabic], i) => {
      sung[i]!.lyric = [{ text, version: 'und', ...(syllabic ? { syllabic } : {}) }]
    })
    doc.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
    writeFileSync(join(dir, 'rtl.gladmusic'), serializeText(doc))
    const pdf = await cli(['music', 'render', 'rtl.gladmusic', '--out', 'rtl.pdf'], dir)
    expect(pdf.code, pdf.stdout).toBe(0)
    const { pdfToText } = await import('@gladoffice/file-parse')
    const text = await pdfToText(new Uint8Array(readFileSync(join(dir, 'rtl.pdf'))))
    // jeem after hah: letters sharing an outline still read back as themselves
    for (const word of ['יום', 'הו', 'לדת', 'שמח', 'نة', 'حلوة', 'جميل'])
      expect(text).toContain(word)
    expect(pdf.json().detail.warnings.join(' ')).toMatch(/right-to-left lyrics/)
  })

  it('music render spaces Hebrew and Arabic lyrics by the faces the PDF draws them in', async () => {
    const dir = tempDir()
    /** how many lines twelve bars of four such words take */
    const lines = async (name: string, text: string) => {
      const doc = newScore('Wide')
      const [bar] = doc.sections[0]!.bars
      doc.sections[0]!.bars = Array.from({ length: 12 }, () => ({
        ...bar!,
        notes: {
          melody: Array.from({ length: 4 }, () => ({
            pitch: 67,
            dur: { base: 4 as const },
            lyric: [{ text, version: 'und' }],
          })),
        },
      }))
      doc.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
      writeFileSync(join(dir, `${name}.gladmusic`), serializeText(doc))
      const out = await cli(
        ['music', 'render', `${name}.gladmusic`, '--format', 'svg', '--out', `${name}.svg`],
        dir,
      )
      expect(out.code, out.stdout).toBe(0)
      const svg = readFileSync(join(dir, `${name}.svg`), 'utf8')
      const words = [...svg.matchAll(/<text([^>]*)>([^<]*)</g)].filter((m) => m[2] === text)
      expect(words).toHaveLength(48)
      // x starts again at the left on each line
      const xs = words.map((m) => Number(/ x="([\d.]+)"/.exec(m[1]!)![1]))
      return 1 + xs.filter((x, i) => i > 0 && x < xs[i - 1]!).length
    }
    // half an em a letter is right for the n of Times and was the estimate for a shin, which
    // Heebo draws 0.8 em wide: fewer bars fit on a line
    expect(await lines('hebrew', 'ששששש')).toBeGreaterThan(await lines('latin', 'nnnnn'))
  })

  it('music render PDF shapes Devanagari lyrics, which read back as written', async () => {
    const dir = tempDir()
    const doc = newScore('Hindi lyrics')
    const melody = doc.sections[0]!.bars[0]!.notes
    melody.melody = [{ pitch: 67, dur: { base: 1 as const } }]
    melody.melody[0]!.lyric = [{ text: 'दुनिया', version: 'hi' }]
    doc.lyrics = { default: 'hi', versions: { hi: { lang: 'hi' } } }
    writeFileSync(join(dir, 'hi.gladmusic'), serializeText(doc))
    const pdf = await cli(['music', 'render', 'hi.gladmusic', '--out', 'hi.pdf'], dir)
    expect(pdf.code, pdf.stdout).toBe(0)
    const glyphs = await shownGlyphText(new Uint8Array(readFileSync(join(dir, 'hi.pdf'))))
    // read back as written; the order drawn (ि before न) is pdf-text's own test, indic.test.ts
    expect(glyphs.join('')).toContain('दुनिया')
  })

  it('music render PDF refuses to leave out characters no font draws, unless told to', async () => {
    const dir = tempDir()
    const doc = newScore('Missing glyphs')
    for (const bar of doc.sections[0]!.bars)
      bar.notes.melody = [0, 1, 2, 3].map(() => ({ pitch: 67, dur: { base: 4 as const } }))
    const sung = doc.sections[0]!.bars.flatMap((b) => b.notes.melody!)
    // Syriac: right to left, and no GladOffice font draws it; CJK: Times does not, a GladOffice face does
    // a thin space: no WinAnsi code, so its word goes the shaped way too
    ;['ܫܠܡ', '卡农', 'day', 'A\u{2009}B', 'שלום!'].forEach(
      (text, i) => (sung[i]!.lyric = [{ text, version: 'und' }]),
    )
    doc.lyrics = { default: 'und', versions: { und: { lang: 'und' } } }
    writeFileSync(join(dir, 'gaps.gladmusic'), serializeText(doc))
    const refused = await cli(['music', 'render', 'gaps.gladmusic', '--out', 'gaps.pdf'], dir)
    expect(refused.code).toBe(1)
    expect(refused.json().code).toBe('unsupported')
    expect(refused.json().message).toContain('ܫ')
    expect(refused.json().message).not.toContain('卡')
    expect(existsSync(join(dir, 'gaps.pdf'))).toBe(false)
    const allowed = await cli(
      ['music', 'render', 'gaps.gladmusic', '--out', 'gaps.pdf', '--allow-missing-fonts'],
      dir,
    )
    expect(allowed.code, allowed.stdout).toBe(0)
    expect([...allowed.json().detail.missing].sort()).toEqual([...'ܫܠܡ'].sort())
    const { pdfToText } = await import('@gladoffice/file-parse')
    const text = await pdfToText(new Uint8Array(readFileSync(join(dir, 'gaps.pdf'))))
    expect(text).toContain('卡农')
    expect(text).toContain('day')
    expect(text).toMatch(/A\s?B/)
    // the text face draws the sign, the Hebrew face the letters: both there
    expect(text).toMatch(/שלום.*!|!.*שלום/)
  })

  it('music render writes one PNG per page of the PDF, or the page asked for', async () => {
    const dir = tempDir()
    const path = await song(dir)
    const { findBrowser, rasterizeSvgs } = await import('../src/formats/diagrams')
    // without a browser: the reason, nothing drawn
    expect(await rasterizeSvgs(['<svg width="10" height="10"></svg>'], () => null)).toEqual({
      reason: 'needs Chrome, Chromium or Edge, and none was found',
    })
    // --page is for PNG pages only
    const pdfPage = await cli(['music', 'render', path, '--out', 'p.pdf', '--page', '1'], dir)
    expect(pdfPage.json().code).toBe('invalid_argument')
    const png = await cli(['music', 'render', path, '--out', 'score.png'], dir)
    if (findBrowser()) {
      // the PDF's one page, at 2x its size in points (A4 or Letter by the locale)
      expect(png.code, png.stdout).toBe(0)
      expect(png.json().summary).toMatch(/→ score\.png \(1 page\)$/)
      expect(png.json().detail).toMatchObject({ pages: 1, files: [join(dir, 'score.png')] })
      const bytes = readFileSync(join(dir, 'score.png'))
      expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG')
      const size = [bytes.readUInt32BE(16), bytes.readUInt32BE(20)]
      expect([
        [1190, 1682],
        [1224, 1584],
      ]).toContainEqual(size)
      // a longer score: a PNG a page beside --out, or the page asked for alone
      const long = await song(dir, 'long.gladmusic', [
        '--chords',
        Array(12).fill('C G Am F').join(' '),
      ])
      const all = await cli(['music', 'render', long, '--out', 'long.png'], dir)
      expect(all.code, all.stdout).toBe(0)
      const pages = all.json().detail.pages as number
      expect(pages).toBeGreaterThan(1)
      expect(all.json().detail.files).toEqual(
        Array.from({ length: pages }, (_, i) => join(dir, `long-${i + 1}.png`)),
      )
      expect(existsSync(join(dir, 'long.png'))).toBe(false)
      // the one-page score written over the same name: the older pages are named, and kept
      const shorter = await cli(['music', 'render', path, '--out', 'long.png'], dir)
      expect(shorter.json().warnings?.[0]?.code).toBe('stale_pages')
      expect(existsSync(join(dir, 'long-1.png'))).toBe(true)
      const second = await cli(['music', 'render', long, '--out', 'p2.png', '--page', '2'], dir)
      expect(second.json().detail.files).toEqual([join(dir, 'p2.png')])
      const past = await cli(['music', 'render', long, '--out', 'p.png', '--page', '99'], dir)
      expect(past.json().code).toBe('invalid_argument')
    } else {
      expect(png.code).toBe(1)
      expect(png.json().code).toBe('unsupported')
      expect(png.json().message).toMatch(/Chrome, Chromium or Edge/)
    }
  }, 300_000)

  it('music render names the older page files it did not write and deletes none', async () => {
    const { stalePages } = await import('../src/commands/music-run')
    const dir = tempDir()
    const names = ['x.png', 'x-1.png', 'x-2.png', 'x-10.png', 'x-3.png', 'x-02.png', 'x-a.png']
    for (const name of [...names, 'x-2.jpg', 'xx-4.png', 'y-5.png'])
      writeFileSync(join(dir, name), '')
    const written = ['x-1.png', 'x-2.png'].map((name) => join(dir, name))
    expect(stalePages(written[0]!, 'x.png', written)).toEqual(
      ['x-3.png', 'x-10.png'].map((name) => join(dir, name)),
    )
    // one page written to --out: every numbered page beside it is older
    expect(stalePages(join(dir, 'x.png'), 'x.png', [join(dir, 'x.png')])).toEqual(
      ['x-1.png', 'x-2.png', 'x-3.png', 'x-10.png'].map((name) => join(dir, name)),
    )
    for (const name of names) expect(existsSync(join(dir, name))).toBe(true)
    // a folder that cannot be listed names none: the pages were written all the same
    expect(stalePages(join(dir, 'gone', 'x.png'), 'x.png', [join(dir, 'gone', 'x.png')])).toEqual(
      [],
    )
    // Windows and macOS file names ignore case: X-4.PNG is a page of x.png there, and the
    // x-3.png written over X-3.PNG keeps the older name
    writeFileSync(join(dir, 'X-4.PNG'), '')
    expect(stalePages(written[0]!, 'x.png', [...written, join(dir, 'X-3.PNG')])).toEqual(
      ['X-4.PNG', 'x-10.png'].map((name) => join(dir, name)),
    )
    // lower case makes İ two characters
    writeFileSync(join(dir, 'İstanbul-3.png'), '')
    expect(stalePages(join(dir, 'İstanbul.png'), 'İstanbul.png', [])).toEqual([
      join(dir, 'İstanbul-3.png'),
    ])
  })

  it('convert turns gladmusic into MusicXML and MIDI and back', async () => {
    const dir = tempDir()
    const path = await song(dir)
    await cli(
      [
        'music',
        'apply',
        path,
        '--ops',
        writeOps(dir, [{ op: 'paste', section: 'a', bar: 1, clip: TWINKLE }]),
      ],
      dir,
    )
    const xml = await cli(['convert', path, '--to', 'musicxml'], dir)
    expect(xml.code, xml.stdout).toBe(0)
    const text = readFileSync(join(dir, 'song.musicxml'), 'utf8')
    expect(text).toBe(exportMusicXml(parseMusicFile(readFileSync(path))).text)
    const back = await cli(
      ['convert', join(dir, 'song.musicxml'), '--to', 'gladmusic', '--out', 'back.gladmusic'],
      dir,
    )
    expect(back.code, back.stdout).toBe(0)
    const again = parseMusicFile(readFileSync(join(dir, 'back.gladmusic')))
    const melody = again.tracks.find((t) => t.kind === 'notes')!
    const first = again.sections[0]!.bars[0]!.notes[melody.id]!.map((e) => e.pitch)
    expect(first).toEqual([60, 60, 67, 67])
    const mid = await cli(['convert', path, '--to', 'mid'], dir)
    expect(mid.code, mid.stdout).toBe(0)
    expect(readFileSync(join(dir, 'song.mid')).subarray(0, 4).toString()).toBe('MThd')
    const fromMid = await cli(
      ['convert', join(dir, 'song.mid'), '--to', 'gladmusic', '--out', 'mid.gladmusic'],
      dir,
    )
    expect(fromMid.code, fromMid.stdout).toBe(0)
    expect(parseMusicFile(readFileSync(join(dir, 'mid.gladmusic'))).global.bpm).toBe(100)
    const wrong = await cli(['convert', path, '--to', 'docx'], dir)
    expect(wrong.json().code).toBe('unsupported')
  })

  it('convert takes ABC notation both ways', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'tune.abc'), TWINKLE_ABC)
    const imported = await cli(['convert', join(dir, 'tune.abc'), '--to', 'gladmusic'], dir)
    expect(imported.code, imported.stdout).toBe(0)
    const doc = parseMusicFile(readFileSync(join(dir, 'tune.gladmusic')))
    expect(doc.meta.title).toBe('Twinkle')
    const melody = doc.tracks.find((t) => t.kind === 'notes')!
    expect(doc.sections[0]!.bars[0]!.notes[melody.id]!.map((e) => e.pitch)).toEqual([
      60, 60, 67, 67,
    ])
    const exported = await cli(
      ['convert', join(dir, 'tune.gladmusic'), '--to', 'abc', '--out', 'again.abc'],
      dir,
    )
    expect(exported.code, exported.stdout).toBe(0)
    expect(readFileSync(join(dir, 'again.abc'), 'utf8')).toBe(exportAbc(doc).text)
  })

  it('convert reports what a music conversion dropped in detail.report and a music_deviations warning', async () => {
    const dir = tempDir()
    // the second tune is dropped: an ABC import takes one tune
    writeFileSync(join(dir, 'two.abc'), `${TWINKLE_ABC}\nX:2\nT:Second\nK:G\nG A B c |\n`)
    const lossy = await cli(['convert', join(dir, 'two.abc'), '--to', 'gladmusic'], dir)
    expect(lossy.code, lossy.stdout).toBe(0)
    const { detail, warnings } = lossy.json()
    expect(detail.report).toContainEqual(
      expect.objectContaining({ kind: 'dropped', what: expect.stringMatching(/1 more tune/) }),
    )
    expect(detail.deviations).toBe(detail.report.length)
    expect(warnings).toContainEqual(
      expect.objectContaining({
        code: 'music_deviations',
        message: expect.stringMatching(/^\d+ /),
      }),
    )
    // an export drops too: MusicXML takes the default lyric version alone
    const path = await song(dir)
    const versions = await cli(
      [
        'music',
        'apply',
        path,
        '--ops',
        writeOps(dir, [
          { op: 'paste', section: 'a', bar: 1, clip: TWINKLE },
          { op: 'addLyricVersion', lang: 'en' },
          { op: 'addLyricVersion', lang: 'de' },
        ]),
      ],
      dir,
    )
    expect(versions.code, versions.stdout).toBe(0)
    const exported = await cli(['convert', path, '--to', 'musicxml'], dir)
    expect(exported.code, exported.stdout).toBe(0)
    expect(exported.json().detail.report).toContainEqual(
      expect.objectContaining({ kind: 'dropped', what: 'lyric versions other than the default' }),
    )
    expect(exported.json().warnings).toContainEqual(
      expect.objectContaining({ code: 'music_deviations' }),
    )
    // a clean conversion has an empty report and no warning
    writeFileSync(join(dir, 'one.abc'), TWINKLE_ABC)
    const clean = await cli(['convert', join(dir, 'one.abc'), '--to', 'gladmusic'], dir)
    expect(clean.json().detail).toMatchObject({ report: [], deviations: 0 })
    expect(clean.json().warnings ?? []).not.toContainEqual(
      expect.objectContaining({ code: 'music_deviations' }),
    )
  })

  it('music create builds a song from ABC notation', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'tune.abc'), TWINKLE_ABC)
    const path = await song(dir, 'abc.gladmusic', ['--abc', join(dir, 'tune.abc')])
    const doc = parseMusicFile(readFileSync(path))
    expect([doc.meta.title, doc.global.bpm]).toEqual(['Twinkle', 100])
    const melody = doc.tracks.find((t) => t.kind === 'notes')!
    expect(doc.sections[0]!.bars[1]!.notes[melody.id]!.map((e) => e.pitch)).toEqual([69, 69, 67])
    const titled = await song(dir, 'titled.gladmusic', [
      '--abc',
      join(dir, 'tune.abc'),
      '--title',
      'Little star',
    ])
    expect(parseMusicFile(readFileSync(titled)).meta.title).toBe('Little star')
    // the starter's options do not mix with a song from ABC
    const both = await cli(
      [
        'music',
        'create',
        '--out',
        'both.gladmusic',
        '--abc',
        join(dir, 'tune.abc'),
        '--chords',
        'C G',
      ],
      dir,
    )
    expect(both.json()).toMatchObject({ code: 'invalid_argument' })
    expect(existsSync(join(dir, 'both.gladmusic'))).toBe(false)
  })

  it('music harmonize suggests chords with alternatives and writes nothing', async () => {
    const dir = tempDir()
    const path = await song(dir)
    await cli(
      [
        'music',
        'apply',
        path,
        '--ops',
        writeOps(dir, [{ op: 'paste', section: 'a', bar: 1, clip: TWINKLE }]),
      ],
      dir,
    )
    const before = readFileSync(path, 'utf8')
    const r = await cli(['music', 'harmonize', path, '--section', 'a', '--to-bar', '2'], dir)
    expect(r.code, r.stdout).toBe(0)
    const chords = r.json().detail.chords
    expect(chords.map((c: { symbol: string }) => c.symbol)).toEqual(['C', 'F', 'C'])
    expect(chords[0]).toMatchObject({ bar: 1, beat: 1, degree: 'I' })
    expect(chords[0].alternatives.length).toBeGreaterThan(0)
    expect(readFileSync(path, 'utf8')).toBe(before)
    const missing = await cli(['music', 'harmonize', path, '--section', 'q'], dir)
    expect(missing.json().code).toBe('target_not_found')
  })

  it('music search sorts the real catalogue and rejects an unknown sort', async () => {
    const dir = tempDir()
    const popular = await cli(['music', 'search', '--sort', 'popularity', '--limit', '3'], dir)
    expect(popular.code, popular.stdout).toBe(0)
    expect(popular.json().detail.pieces[0]).toMatchObject({
      id: 'classical-beethoven-fur-elise',
      popularity: 100,
    })
    const slow = await cli(['music', 'search', 'Chopin', '--sort', 'tempo', '--limit', '200'], dir)
    expect(slow.code, slow.stdout).toBe(0)
    const bpms = slow.json().detail.pieces.map((p: { bpm: number }) => p.bpm)
    expect(bpms.length).toBeGreaterThan(10)
    expect(bpms).toEqual([...bpms].sort((a, b) => a - b))
    const bad = await cli(['music', 'search', '--sort', 'random'], dir)
    expect(bad.code).toBe(1)
    expect(bad.json()).toMatchObject({
      code: 'invalid_argument',
      suggestion: expect.stringContaining('popularity'),
    })
  })

  it('music search without --json prints each piece once', async () => {
    const r = await run(['music', 'search', 'Irish', '--limit', '2'], { cwd: tempDir(), env })
    expect(r.code, r.stderr).toBe(0)
    // the pieces are a table (ID, TITLE, KEY, BPM, LENGTH): the first id is under the header
    const lines = r.stdout.split('\n')
    const head = lines.findIndex((line) => /^ {2}ID {2,}TITLE\b/.test(line))
    const id = lines[head + 1]?.trim().split(/\s+/)[0]
    expect(id).toBeTruthy()
    expect(r.stdout.split(id!).length - 1).toBe(1)
  })

  it('music search finds library pieces by words and facets', async () => {
    const dir = tempDir()
    const r = await cli(['music', 'search', 'Irish', '--limit', '3'], dir)
    expect(r.code, r.stdout).toBe(0)
    const { total, pieces } = r.json().detail
    expect(total).toBeGreaterThan(3)
    expect(pieces).toHaveLength(3)
    expect(pieces[0]).toHaveProperty('id')
    expect(pieces[0]).toHaveProperty('bpm')
    const calm = await cli(['music', 'search', '--mood', 'calm', '--tempo', 'slow', '--loop'], dir)
    for (const p of calm.json().detail.pieces) {
      expect(p.moods).toContain('calm')
      expect(p.loop).toBe(true)
    }
    const none = await cli(['music', 'search', '--style', 'no-such-style'], dir)
    expect(none.json().detail.total).toBe(0)
    const away = await cli(['music', 'search', 'Irish'], dir)
    expect(away.code).toBe(0)
    const nowhere = await run(['music', 'search', 'Irish', '--json'], {
      cwd: dir,
      env: { ...env, GLADOFFICE_MUSIC_LIBRARY: join(dir, 'nothing-here') },
    })
    expect(nowhere.code).toBe(4)
    expect(nowhere.json()).toMatchObject({
      code: 'unavailable',
      detail: { needs: 'library:music' },
    })
  })

  it('music search takes its words quoted or not and ranks a title word above the composer alone', async () => {
    const dir = tempDir()
    for (const words of [['bach minuet'], ['bach', 'minuet']]) {
      const r = await cli(['music', 'search', ...words, '--limit', '3'], dir)
      expect(r.code, r.stdout).toBe(0)
      // the minuet by name before Bach's suites, whose minuet only their description names
      expect(r.json().detail.pieces[0].id).toBe('classical-bach-minuet-bwv842')
    }
  })

  it('music search prints a table in human mode', async () => {
    const dir = tempDir()
    const r = await run(['music', 'search', 'Irish', '--limit', '3'], { cwd: dir, env })
    expect(r.code, r.stdout).toBe(0)
    const lines = r.stdout.split('\n')
    expect(lines[0]).toMatch(/^\d+ pieces, the first 3:$/)
    expect(lines[1]).toMatch(/^ {2}ID +TITLE +KEY +BPM +LENGTH$/)
    // the columns line up: each row's title starts where the header's does
    const at = lines[1]!.indexOf('TITLE')
    for (const row of lines.slice(2, 5)) expect(row[at - 1]).toBe(' ')
    expect(lines.slice(2, 5).every((row) => /\d+:\d\d/.test(row))).toBe(true)
    expect(r.stdout).not.toMatch(/\[\{|pieces:/)
  })

  it('music search --author finds every effort of a model', async () => {
    const dir = tempDir()
    const efforts = async (author: string) => {
      const r = await cli(['music', 'search', '--author', author, '--limit', '200'], dir)
      expect(r.code, r.stdout).toBe(0)
      return new Set(r.json().detail.pieces.map((p: { author: string }) => p.author))
    }
    const all = await efforts('Claude Opus 5.5')
    expect(all).toEqual(new Set(['Claude Opus 5.5 medium', 'Claude Opus 5.5 xhigh']))
    expect(await efforts('Claude Opus 5.5 xhigh')).toEqual(all)
  })

  it('music search with no match lists the values the other filters allow', async () => {
    const dir = tempDir()
    const r = await cli(['music', 'search', '--place', 'ireland', '--mood', 'no-such-mood'], dir)
    expect(r.code, r.stdout).toBe(0)
    const { total, instead } = r.json().detail
    expect(total).toBe(0)
    expect(instead.mood.length).toBeGreaterThan(0)
    expect(instead.mood[0]).toMatchObject({ value: expect.any(String), pieces: expect.any(Number) })
    // dropping the place still leaves the unknown mood: nothing to suggest for it
    expect(instead.place).toBeUndefined()
    expect(r.json().summary).toContain('with the rest of the search: mood ')
  })

  it('music open copies a library piece into a new file', async () => {
    const dir = tempDir()
    const [first] = (await cli(['music', 'search', '--limit', '1'], dir)).json().detail.pieces
    const r = await cli(['music', 'open', first.id, '--out', 'piece.gladmusic'], dir)
    expect(r.code, r.stdout).toBe(0)
    const doc = parseMusicFile(readFileSync(join(dir, 'piece.gladmusic')))
    expect(doc.global.bpm).toBe(first.bpm)
    const again = await cli(['music', 'open', first.id, '--out', 'piece.gladmusic'], dir)
    expect(again.json().code).toBe('output_exists')
    const unknown = await cli(['music', 'open', 'no-such-piece', '--out', 'n.gladmusic'], dir)
    expect(unknown.json().code).toBe('target_not_found')
  })

  it('music open writes the library piece as .gladmusic or MusicXML', async () => {
    // a library of two pieces, one with its score in the MusicXML pack (music-library.md)
    const library = tempDir()
    const real = join(import.meta.dirname, '..', '..', 'music-library', 'library')
    const main = JSON.parse(readFileSync(join(real, 'catalog.json'), 'utf8'))
    const first = main.shards.find(
      (shard: { collection: string }) => shard.collection === 'classical',
    )
    const source = JSON.parse(readFileSync(join(real, first.path, 'catalog.json'), 'utf8'))
    // the real pieces may have pack scores: the second is made one without
    const [scored, { score: _score, ...plain }] = source.pieces.slice(0, 2)
    const { shards: _, ...rest } = main
    writeFileSync(
      join(library, 'catalog.json'),
      JSON.stringify({
        ...rest,
        authors: source.authors,
        pieces: [{ ...scored, score: 1 }, plain],
      }),
    )
    writeFileSync(join(library, 'search.json'), JSON.stringify({ license: '', descriptions: {} }))
    mkdirSync(join(library, 'pieces'))
    mkdirSync(join(library, 'scores'))
    for (const { id } of [scored, plain])
      writeFileSync(
        join(library, 'pieces', `${id}.gladmusic`),
        readFileSync(join(real, 'pieces', `${id}.gladmusic`)),
      )
    const mxl = new Uint8Array([80, 75, 3, 4, 1, 2])
    writeFileSync(join(library, 'scores', `${scored.id}.mxl`), mxl)
    const withLibrary = { ...env, GLADOFFICE_MUSIC_LIBRARY: library }
    const open = (argv: string[], dir: string) =>
      run(['music', 'open', ...argv, '--json'], { cwd: dir, env: withLibrary })
    const dir = tempDir()
    const r = await open([scored.id, '--out', 'score.mxl'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(new Uint8Array(readFileSync(join(dir, 'score.mxl')))).toEqual(mxl)
    expect(r.json().summary).toContain('MusicXML')
    const own = await open([scored.id, '--out', 'piece.gladmusic'], dir)
    expect(own.code, own.stdout).toBe(0)
    expect(parseMusicFile(readFileSync(join(dir, 'piece.gladmusic'))).meta.title).toBe(scored.name)
    // a piece the pack has no score of: exported from the piece, as the library view does
    const none = await open([plain.id, '--out', 'none.mxl'], dir)
    expect(none.code, none.stdout).toBe(0)
    expect(none.json().summary).toContain('exported as MusicXML')
    const back = await importMusicXml(new Uint8Array(readFileSync(join(dir, 'none.mxl'))))
    expect(back.doc.tracks.length).toBe(
      parseMusicFile(readFileSync(join(library, 'pieces', `${plain.id}.gladmusic`))).tracks.length,
    )
  })

  it('guide music says how to bring in a song from a local music model', async () => {
    const all = await run(['guide', 'music'], { cwd: tempDir(), env })
    expect(all.stdout).toContain('YuE2')
    expect(all.stdout).toContain('music_create')
  })

  it("guide music lists the op groups and one group's fields", async () => {
    const dir = tempDir()
    const all = await run(['guide', 'music'], { cwd: dir, env })
    expect(all.code).toBe(0)
    for (const group of ['Notes', 'Lyrics', 'Clipboard', 'Harmony', 'Tracks', 'Sound', 'Song'])
      expect(all.stdout).toContain(`${group} (`)
    const tracks = await run(['guide', 'music', 'tracks'], { cwd: dir, env })
    expect(tracks.stdout).toContain('freezeTrack {track')
    expect(tracks.stdout).toContain('setTrackName {track')
    expect(tracks.stdout).not.toContain('setNote')
    const op = await cli(['guide', 'music', 'setLyrics'], dir)
    expect(op.json().detail.schema.properties.text).toBeDefined()
    // a ramp prints its own rit. or accel.: no words needed
    const setBar = await cli(['guide', 'music', 'setBar'], dir)
    expect(setBar.json().detail.schema.properties.ramp.description).toMatch(
      /prints "rit\." or "accel\."/,
    )
  })
})
