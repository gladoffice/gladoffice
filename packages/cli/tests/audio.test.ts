// SPDX-License-Identifier: Apache-2.0
// Sound files in the CLI and MCP (docs/spec/audio.md, AI).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { mp3Kbps } from '@gladoffice/audio-core'
import { readFlac } from '@gladoffice/audio-core/flac-decode'
import { AUDIO_OP_NAMES } from '@gladoffice/audio-core/ops'
import { defaultRegistry } from '../src/cli'
import { decodeInBrowser } from '../src/formats/audio-decode'
import { encodeSound } from '../src/formats/audio'
import { findBrowser } from '../src/formats/diagrams'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { CliError, EXIT } from '../src/result'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const RATE = 8000

/** half a second of silence, two seconds of a quiet tone, half a second of silence */
function voice(dir: string, name = 'voice.wav') {
  const left = new Float32Array(3 * RATE)
  for (let i = 0; i < 2 * RATE; i++)
    left[RATE / 2 + i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / RATE)
  const path = join(dir, name)
  writeFileSync(path, writeWav([left, left.slice()], RATE))
  return path
}

const peak = (channels: Float32Array[]) =>
  Math.max(...channels.map((c) => c.reduce((m, x) => Math.max(m, Math.abs(x)), 0)))

let ctx: McpContext
let client: Client
let dir: string

beforeAll(async () => {
  dir = tempDir()
  ctx = createContext({ cwd: dir, env, log: () => {} })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'audio', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text
  return { isError: r.isError === true, text: text ?? '', json: () => JSON.parse(text ?? '') }
}

describe('audio command', () => {
  it('audio_apply reports the measured normalization peak separately from mix loudness', async () => {
    const file = voice(dir, 'peak.wav')
    const out = join(dir, 'peak.flac')
    const result = await call('audio_apply', {
      file,
      out,
      bits: 24,
      ops: [
        { op: 'normalize', peakDb: -1 },
        { op: 'normalize', peakDb: -3 },
        { op: 'gain', db: -6 },
      ],
    })
    expect(result.isError, result.text).toBe(false)
    const { summary, detail } = result.json()
    expect(summary).toContain('After op 1 (normalize), the affected range peaked at −3.0 dBFS')
    expect(summary).toContain('−16 LUFS')
    expect(detail.normalization).toEqual([
      { index: 0, requested_peak_dbfs: -1, measured_peak_dbfs: -1 },
      { index: 1, requested_peak_dbfs: -3, measured_peak_dbfs: -3 },
    ])
    expect(peak(readFlac(readFileSync(out)).channels)).toBeCloseTo(10 ** (-9 / 20), 5)
  })

  it('audio_read describes a WAV', async () => {
    const path = voice(dir)
    const r = await cli(['audio', 'read', path], dir)
    expect(r.code, r.stdout).toBe(0)
    const detail = r.json().detail
    expect(detail).toMatchObject({ sampleRate: RATE, channels: 2, seconds: 3 })
    expect(detail.tracks[0]).toMatchObject({ name: 'voice', seconds: 3 })
    expect(detail.tracks[0].quiet).toEqual([
      { from: 0, to: 0.5 },
      { from: 2.5, to: 3 },
    ])
    expect(detail.tracks[0].loudness).toBeLessThan(-10)
    expect(
      detail.tracks[0].sections.map((x: { from: number; to: number }) => [x.from, x.to]),
    ).toEqual([
      [0, 0.5],
      [0.5, 2.5],
      [2.5, 3],
    ])
    // the same through the MCP server, without the samples
    const mcp = await call('audio_read', { file: path })
    expect(mcp.isError, mcp.text).toBe(false)
    expect(mcp.json().detail.tracks[0].id).toBe(detail.tracks[0].id)
    expect(mcp.text.length).toBeLessThan(3000)
    // a damaged MP3 says so: the browser cannot decode it, or there is no browser
    writeFileSync(join(dir, 'song.mp3'), new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0]))
    const mp3 = await cli(['audio', 'read', join(dir, 'song.mp3')], dir)
    expect(mp3.code).not.toBe(0)
    expect(mp3.json().message).toContain(findBrowser() ? 'damaged' : 'WAV and FLAC')
  })

  it('audio_apply trims and normalizes a WAV', async () => {
    const path = voice(dir, 'trim.wav')
    const out = join(dir, 'trimmed.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'trim', from: 0.5, to: 2.5 },
        { op: 'normalize', peakDb: -1 },
      ],
      out,
    })
    expect(r.isError, r.text).toBe(false)
    const wav = readWav(readFileSync(out))
    expect(wav.channels[0]!.length).toBe(2 * RATE)
    expect(peak(wav.channels)).toBeCloseTo(10 ** (-1 / 20), 2)
    // a rejected op names its index and changes nothing
    const bad = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'gain', db: 6 },
        { op: 'fadeIn', to: 9 },
      ],
    })
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('op 1 (fadeIn)')
    expect(readWav(readFileSync(path)).channels[0]!.length).toBe(3 * RATE)
    const check = await call('audio_check', { file: out, target: -16 })
    expect(check.isError, check.text).toBe(false)
    const codes = check.json().detail.issues.map((i: { code: string }) => i.code)
    expect(codes).toContain('loudness')
    expect(codes).not.toContain('leading-silence')
  })

  it('audio_apply compresses and limits a WAV', async () => {
    const path = voice(dir, 'dynamics.wav')
    const out = join(dir, 'limited.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'compressor', thresholdDb: -24, ratio: 4, makeupDb: 6 },
        { op: 'limiter', gainDb: 12, ceilingDb: -2 },
      ],
      out,
    })
    expect(r.isError, r.text).toBe(false)
    const level = peak(readWav(readFileSync(out)).channels)
    expect(level).toBeLessThanOrEqual(10 ** (-2 / 20) + 1e-4)
    expect(level).toBeGreaterThan(0.7)
  })

  it('audio_apply adds labels a WAV keeps, and audio_render writes a file per label range', async () => {
    const path = voice(dir, 'labelled.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'addLabel', text: 'Lead-in', at: 0, to: 0.5 },
        { op: 'addLabel', text: 'Tone', at: 0.5, to: 2.5 },
        { op: 'addLabel', text: 'Mark', at: 1 },
      ],
    })
    expect(r.isError, r.text).toBe(false)
    const read = await call('audio_read', { file: path })
    expect(read.json().detail.labels).toEqual(
      [
        { id: 'l1', from: 0, to: 0.5, text: 'Lead-in' },
        { id: 'l3', from: 1, to: 1, text: 'Mark' },
        { id: 'l2', from: 0.5, to: 2.5, text: 'Tone' },
      ]
        .sort((a, b) => a.from - b.from)
        .map((l, i) => ({ ...l, id: `l${i + 1}` })),
    )
    const parts = await call('audio_render', {
      file: path,
      out: join(dir, 'parts', 'take.flac'),
      labels: true,
    })
    expect(parts.isError, parts.text).toBe(false)
    const files = parts.json().detail.files as string[]
    expect(files.map((f) => f.split(/[\\/]/).pop())).toEqual([
      'take 01 Lead-in.flac',
      'take 02 Tone.flac',
    ])
    expect(readFlac(readFileSync(files[1]!)).channels[0]!.length).toBe(2 * RATE)
  })

  it('a cut in a FLAC with chapters moves them, and names the one that went with its sound', async () => {
    const wav = voice(dir, 'chapters.wav')
    const path = join(dir, 'chapters.flac')
    const made = await call('audio_apply', {
      file: wav,
      ops: [
        { op: 'addLabel', text: 'One', at: 0.5 },
        { op: 'addLabel', text: 'Two', at: 2, to: 2.5 },
      ],
      out: path,
    })
    expect(made.isError, made.text).toBe(false)
    const cut = await call('audio_apply', {
      file: path,
      ops: [{ op: 'delete', from: 0.25, to: 1.25 }],
    })
    expect(cut.isError, cut.text).toBe(false)
    expect(cut.text).toContain('1 label(s) went with their sound: \\"One\\"')
    const read = await call('audio_read', { file: path })
    expect(read.json().detail.labels).toEqual([{ id: 'l1', from: 1, to: 1.5, text: 'Two' }])
  })

  it('audio_apply inserts a built-in sound effect', async () => {
    const path = voice(dir, 'sfx.wav')
    const out = join(dir, 'with-sfx.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [{ op: 'insertSound', sound: 'coin', at: 0.25 }],
      out,
    })
    expect(r.isError, r.text).toBe(false)
    const wav = readWav(readFileSync(out))
    // longer by the sound, and the sound is heard in the first half second of silence
    expect(wav.channels[0]!.length).toBeGreaterThan(3 * RATE)
    expect(peak(wav.channels.map((c) => c.subarray(RATE / 4, RATE / 2)))).toBeGreaterThan(0.05)
    const bad = await call('audio_apply', {
      file: path,
      ops: [{ op: 'insertSound', sound: 'koin' }],
    })
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('coin')
  })

  it('audio apply --quiet gives counts and no records', async () => {
    const path = voice(dir, 'quiet.wav')
    const ops = [
      { op: 'gain', db: -3 },
      { op: 'gain', from: 0, to: 1, db: -3 },
      { op: 'fadeOut', from: 2.5, to: 3 },
    ]
    const r = await call('audio_apply', { file: path, ops, quiet: true, dry_run: true })
    expect(r.isError, r.text).toBe(false)
    const detail = r.json().detail
    expect(detail.records).toBeUndefined()
    expect(detail.counts).toEqual({ gain: 2, fadeOut: 1 })
    expect(detail).toMatchObject({ ops: 3, seconds: 3, batch: { applied: 3 } })
    expect(detail.check).toBeDefined()
    // without it the records are there, as before
    const loud = await call('audio_apply', { file: path, ops, dry_run: true })
    expect(loud.json().detail.records).toHaveLength(3)
    const opsFile = join(dir, 'quiet-ops.json')
    writeFileSync(opsFile, JSON.stringify(ops))
    const flag = await cli(['audio', 'apply', path, '--ops', opsFile, '--quiet', '--dry-run'], dir)
    expect(flag.code, flag.stdout).toBe(0)
    expect(flag.json().detail.records).toBeUndefined()
    expect(flag.json().detail.counts).toEqual({ gain: 2, fadeOut: 1 })
  })

  it('audio apply warns when the batch lengthens the sound', async () => {
    const path = voice(dir, 'long.wav')
    const hit = voice(dir, 'hit.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [{ op: 'addTrack', name: 'Hit', file: hit, at: 2.5 }],
      dry_run: true,
    })
    expect(r.isError, r.text).toBe(false)
    const out = r.json()
    expect(out.warnings).toEqual([
      expect.objectContaining({
        code: 'lengthened',
        message: expect.stringContaining('setLength'),
      }),
    ])
    expect(out.detail.seconds).toBe(5.5)
    const kept = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'addTrack', name: 'Hit', file: hit, at: 2.5 },
        { op: 'setLength', seconds: 3 },
      ],
      dry_run: true,
    })
    expect(kept.json().warnings).toBeUndefined()
    expect(kept.json().detail.seconds).toBe(3)
  })

  it('audio_unpack and audio_pack give the same project bytes back', async () => {
    const project = join(dir, 'roundtrip.gladaudio')
    const made = await call('audio_apply', {
      file: voice(dir, 'roundtrip.wav'),
      ops: [{ op: 'addLabel', text: 'A', at: 0 }],
      out: project,
    })
    expect(made.isError, made.text).toBe(false)
    const folder = join(dir, 'roundtrip-folder')
    const un = await call('audio_unpack', { file: project, folder })
    expect(un.isError, un.text).toBe(false)
    expect(un.json().detail.tracks).toBe(1)
    const back = join(dir, 'roundtrip-back.gladaudio')
    const packed = await call('audio_pack', { folder, out: back })
    expect(packed.isError, packed.text).toBe(false)
    expect(Buffer.compare(readFileSync(back), readFileSync(project))).toBe(0)
    const again = await call('audio_pack', { folder, out: back })
    expect(again.json().code).toBe('output_exists')
    expect((await call('audio_pack', { folder, out: back, force: true })).isError).toBe(false)
  })

  it('a failed addTrack reports its dependent ops once', async () => {
    const path = voice(dir, 'cascade.wav')
    const r = await call('audio_apply', {
      file: path,
      ops: [
        { op: 'addTrack', name: 'Music', file: join(dir, 'missing.wav') },
        { op: 'gain', track: 't2', db: -6 },
        { op: 'fadeIn', track: 't2', to: 1 },
        { op: 'fadeOut', from: 9, to: 10 },
      ],
    })
    expect(r.isError).toBe(true)
    const err = r.json()
    // the root cause and the independent fault are listed; the two dependent ops are counted
    expect(err.detail.failures.map((f: { index: number }) => f.index)).toEqual([0, 3])
    expect(err.detail.dependent).toMatchObject({ count: 2, indexes: [1, 2] })
    expect(err.message).toContain('op 0 (addTrack)')
    expect(err.message).not.toContain('op 1 (gain)')
  })

  it('an MP3 encoder failure exits with the conversion code', async () => {
    const silence = [new Float32Array(1152), new Float32Array(1152)]
    const error = await encodeSound(silence, 44100, 'mp3', {
      wasm: Uint8Array.of(0, 1, 2, 3),
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CliError)
    expect(error).toMatchObject({ exitCode: EXIT.conversion, reason: 'conversion_failed' })
  })

  it('audio_render writes FLAC and MP3', async () => {
    const path = voice(dir, 'render.wav')
    const flac = join(dir, 'render.flac')
    expect((await call('audio_render', { file: path, out: flac, bits: 24 })).isError).toBe(false)
    const decoded = readFlac(readFileSync(flac))
    expect(decoded).toMatchObject({ sampleRate: RATE, bits: 24 })
    expect(decoded.channels[0]!.length).toBe(3 * RATE)
    // a FLAC opens as a source too
    const back = await cli(['audio', 'read', flac], dir)
    expect(back.json().detail.seconds).toBe(3)
    const mp3 = join(dir, 'render.mp3')
    const r = await call('audio_render', { file: path, out: mp3 })
    expect(r.isError, r.text).toBe(false)
    const bytes = readFileSync(mp3)
    // an MPEG audio frame sync, or an ID3 tag before it
    expect(bytes[0] === 0xff || bytes.subarray(0, 3).toString() === 'ID3').toBe(true)
    expect(bytes.length).toBeGreaterThan(1000)
  })

  it('audio_render writes M4A (AAC-LC) with the bundled encoder, without a browser', async () => {
    // docs/spec/audio.md, Formats: the app's own M4A, by the same fdk-aac encoder
    const path = voice(dir, 'aac.wav')
    const out = join(dir, 'aac.m4a')
    const r = await call('audio_render', { file: path, out })
    expect(r.isError, r.text).toBe(false)
    // the rate of the file written: 8 kHz is resampled to 48 kHz
    expect(JSON.parse(r.text).detail).toMatchObject({
      format: 'm4a',
      bitrate: 192,
      seconds: 3,
      sampleRate: 48000,
    })
    const bytes = readFileSync(out)
    expect(bytes.subarray(4, 8).toString()).toBe('ftyp')
    const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS })
    const track = (await input.getPrimaryAudioTrack())!
    expect((await track.getDecoderConfig())?.codec).toBe('mp4a.40.2')
    // 8 kHz is not an AAC rate here: resampled to 48 kHz; the priming is skipped
    expect(await track.getSampleRate()).toBe(48000)
    expect(await track.computeDuration()).toBeGreaterThanOrEqual(3)
    expect(await track.computeDuration()).toBeLessThan(3 + 1024 / 48000)
    input.dispose()
    // the CLI's own --format, and no --bitrate: AAC is written at 192 kbit/s
    const flagged = await cli(['audio', 'render', path, '--out', 'x.m4a', '--format', 'm4a'], dir)
    expect(flagged.code, flagged.stdout).toBe(0)
    const rate = await call('audio_render', { file: path, out: join(dir, 'y.m4a'), bitrate: 128 })
    expect(rate.isError).toBe(true)
    expect(rate.text).toContain('is for MP3 only')
  })

  it('audio_render writes MP3 at the bitrate asked, 192 kbit/s by default', async () => {
    const path = voice(dir, 'rate.wav')
    // MPEG-1 layer III bitrates by header index
    const KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
    const kbpsOf = (bytes: Uint8Array) => {
      // the first frame is the Xing tag: its length from its own header, then the audio's
      const tag =
        Math.floor((144 * KBPS[bytes[2]! >> 4]! * 1000) / RATE_OF(bytes)) + ((bytes[2]! >> 1) & 1)
      return KBPS[bytes[tag + 2]! >> 4]
    }
    const RATE_OF = (bytes: Uint8Array) => [44100, 48000, 32000][(bytes[2]! >> 2) & 3]!
    const out = join(dir, 'rate.mp3')
    const r = await call('audio_render', { file: path, out, bitrate: 96 })
    expect(r.isError, r.text).toBe(false)
    expect(kbpsOf(readFileSync(out))).toBe(96)
    expect(JSON.parse(r.text).detail.bitrate).toBe(96)
    const plain = join(dir, 'plain.mp3')
    expect((await call('audio_render', { file: path, out: plain })).isError).toBe(false)
    expect(kbpsOf(readFileSync(plain))).toBe(192)
    // a bitrate for WAV or FLAC, or one out of range, is refused
    const bad = await call('audio_render', { file: path, out: join(dir, 'x.mp3'), bitrate: 5 })
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('bitrate')
  })

  it('the audio guide lists every op', async () => {
    const r = await cli(['guide', 'audio'], dir)
    expect(r.code).toBe(0)
    const text = r.json().summary as string
    for (const op of AUDIO_OP_NAMES) expect(text).toContain(`  ${op} {`)
    const group = await call('guide', { domain: 'audio', topic: 'level' })
    expect(group.isError).toBe(false)
    expect(group.text).toContain('normalize')
    expect(group.text).not.toContain('noiseReduction')
  })
})

/** two seconds of a 440 Hz tone at 44.1 kHz, stereo, at -12 dBFS peak */
function tone(dir: string, name: string) {
  const rate = 44100
  const left = new Float32Array(2 * rate)
  for (let i = 0; i < left.length; i++) left[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / rate)
  const path = join(dir, name)
  writeFileSync(path, writeWav([left, left.slice()], rate))
  return path
}

describe('audio files the browser decodes', () => {
  it.skipIf(!findBrowser())(
    "audio read decodes the MP3 audio render writes, with the WAV's length and loudness",
    async () => {
      const wav = tone(dir, 'tone.wav')
      const mp3 = join(dir, 'tone.mp3')
      const render = await cli(['audio', 'render', wav, '--out', mp3, '--bitrate', '96'], dir)
      expect(render.code, render.stdout).toBe(0)
      expect(mp3Kbps(readFileSync(mp3))).toBe(96)
      const before = (await cli(['audio', 'read', wav], dir)).json().detail
      const r = await cli(['audio', 'read', mp3], dir)
      expect(r.code, r.stdout).toBe(0)
      const after = r.json().detail
      expect(after).toMatchObject({ format: 'mp3', sampleRate: 44100, channels: 2 })
      expect(Math.abs(after.seconds - before.seconds)).toBeLessThan(0.03)
      expect(Math.abs(after.tracks[0].loudness - before.tracks[0].loudness)).toBeLessThan(0.5)
      // MCP reads it the same way; an edit of an MP3 goes back in place as MP3 or --out
      const mcp = await call('audio_read', { file: mp3 })
      expect(mcp.isError, mcp.text).toBe(false)
      const out = join(dir, 'tone-cut.wav')
      const cut = await call('audio_apply', {
        file: mp3,
        ops: [{ op: 'trim', from: 0.5, to: 1.5 }],
        out,
      })
      expect(cut.isError, cut.text).toBe(false)
      expect(readWav(readFileSync(out)).channels[0]!.length).toBe(44100)
      const ops = join(dir, 'gain.json')
      writeFileSync(ops, JSON.stringify([{ op: 'gain', db: -6 }]))
      const inPlace = await cli(['audio', 'apply', mp3, '--ops', ops], dir)
      expect(inPlace.code, inPlace.stdout).toBe(0)
      const again = (await cli(['audio', 'read', mp3], dir)).json().detail
      expect(again.format).toBe('mp3')
      expect(again.tracks[0].loudness).toBeLessThan(after.tracks[0].loudness - 5)
      // written back at its own bitrate, not the 192 kbit/s default
      expect(mp3Kbps(readFileSync(mp3))).toBe(96)
    },
    120_000,
  )

  it.skipIf(!findBrowser())(
    'audio apply into a mono 22.05 kHz MP3 keeps it mono at 22.05 kHz',
    async () => {
      // docs/spec/audio.md, Bitrate: a voice memo comes back as it was, not stereo at 48 kHz
      const rate = 22050
      const voice = new Float32Array(2 * rate)
      for (let i = 0; i < voice.length; i++)
        voice[i] = 0.25 * Math.sin((2 * Math.PI * 330 * i) / rate)
      const memo = join(dir, 'memo.mp3')
      writeFileSync(memo, await encodeSound([voice], rate, 'mp3', { kbps: 64, inPlace: true }))
      const ops = join(dir, 'memo-gain.json')
      writeFileSync(ops, JSON.stringify([{ op: 'gain', db: -6 }]))
      const r = await cli(['audio', 'apply', memo, '--ops', ops], dir)
      expect(r.code, r.stdout).toBe(0)
      const read = await cli(['audio', 'read', memo], dir)
      expect(read.code, read.stdout).toBe(0)
      expect(read.json().detail).toMatchObject({ format: 'mp3', sampleRate: rate, channels: 1 })
      expect(mp3Kbps(readFileSync(memo))).toBe(64)
    },
    120_000,
  )

  it('an MP3 without a browser is refused as unavailable, naming WAV and FLAC and the next step', async () => {
    const err = (await decodeInBrowser(
      new Uint8Array([0xff, 0xfb, 0x90, 0]),
      'song.mp3',
      () => null,
    ).then(
      () => undefined,
      (e: unknown) => e,
    )) as { message: string; code: string; suggestion: string }
    expect(err.code).toBe('unavailable')
    expect(err.message).toContain('WAV and FLAC')
    expect(err.suggestion).toContain('Chrome')
    expect(err.suggestion).toContain('WAV or FLAC')
  })

  it('info describes sound files from their headers', async () => {
    const wav = tone(dir, 'info.wav')
    const r = await cli(['info', wav], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({
      format: 'wav',
      seconds: 2,
      sample_rate: 44100,
      channels: 2,
    })
    const flac = join(dir, 'info.flac')
    expect((await cli(['audio', 'render', wav, '--out', flac], dir)).code).toBe(0)
    expect((await cli(['info', flac], dir)).json().detail).toMatchObject({ seconds: 2 })
    const mp3 = join(dir, 'info.mp3')
    expect((await cli(['audio', 'render', wav, '--out', mp3], dir)).code).toBe(0)
    const m = await cli(['info', mp3], dir)
    expect(m.code, m.stdout).toBe(0)
    expect(m.json().detail).toMatchObject({ format: 'mp3', sample_rate: 44100 })
    expect(m.json().summary).toContain('audio read')
    // an AAC of 24 kHz or less: its header's rate may be half of what an HE-AAC plays at
    const aac = join(dir, 'info.aac')
    const frame = [0xff, 0xf1, 0x58, 0x40, 0x01, 0x1f, 0xfc, 0]
    writeFileSync(aac, Uint8Array.from([1, 2, 3, 4].flatMap(() => frame)))
    const a = (await cli(['info', aac], dir)).json()
    expect(a.detail).toMatchObject({ codec: 'AAC', core_sample_rate: 24000 })
    expect(a.detail).not.toHaveProperty('sample_rate')
    expect(a.summary).toContain('24000 Hz (48000 Hz if HE-AAC)')
  })
})
