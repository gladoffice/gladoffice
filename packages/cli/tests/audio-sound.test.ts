// SPDX-License-Identifier: Apache-2.0
// Placed and synthesized sounds in the CLI and MCP (docs/spec/sound-effects.md, Placed and
// synthesized sounds).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { SFX_META } from '@gladoffice/music-core/sfx-meta'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const RATE = 48_000

const peak = (x: Float32Array, from = 0, to = x.length) => {
  let m = 0
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(x[i]!))
  return m
}

describe('sound ops in the CLI', () => {
  it('audio_apply places a synthesized sound', async () => {
    const dir = tempDir()
    const path = join(dir, 'quiet.wav')
    writeFileSync(path, writeWav([new Float32Array(2 * RATE), new Float32Array(2 * RATE)], RATE))
    const out = join(dir, 'hit.wav')
    const ops = [
      { op: 'insertSynth', recipe: 'impact', at: 1, gainDb: -3, pan: -1 },
      { op: 'insertSynth', recipe: 'tick', at: 0.25, params: { freq: 'A6' } },
    ]
    const file = join(dir, 'ops.json')
    writeFileSync(file, JSON.stringify(ops))
    const r = await cli(['audio', 'apply', path, '--ops', file, '--out', out], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const wav = readWav(readFileSync(out))
    // overlaid: nothing moved; the file ends where the impact (1.301 s) ends; the impact on
    // the left only, at -3 dBFS
    expect(wav.channels[0]!.length).toBe(RATE + Math.round(1.301 * RATE))
    expect(20 * Math.log10(peak(wav.channels[0]!, RATE))).toBeCloseTo(-3, 0)
    expect(peak(wav.channels[1]!, RATE)).toBeLessThan(1e-4)
    // the tick on both sides at 0.25 s
    expect(peak(wav.channels[1]!, RATE / 4, RATE / 2)).toBeGreaterThan(0.3)
    expect(peak(wav.channels[0]!, 0, RATE / 4)).toBe(0)
    // a parameter the recipe does not take is refused, naming the recipe's own
    writeFileSync(file, '[{"op":"insertSynth","recipe":"tick","params":{"q":2}}]')
    const bad = await cli(['audio', 'apply', path, '--ops', file], dir)
    expect(bad.code).not.toBe(0)
    expect(bad.stdout + bad.stderr).toContain('tick takes freq')
  }, 180_000)

  it('guide audio sound lists the recipes', async () => {
    const dir = tempDir()
    const r = await cli(['guide', 'audio', 'sound'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const text = r.json().summary as string
    expect(text).toContain('insertSynth {')
    for (const recipe of ['tone', 'noise', 'pluck', 'bell', 'impact', 'tick'])
      expect(text).toContain(`${recipe}: `)
    expect(text).toContain('partials [[1, 1, 0.28]')
    expect(text).toContain('its id from `gladoffice guide audio sounds --query <words>`')
  }, 180_000)

  it('guide audio sounds finds sounds by a query', async () => {
    const dir = tempDir()
    const found = await cli(['guide', 'audio', 'sounds', '--query', 'applause'], dir)
    expect(found.code, found.stdout + found.stderr).toBe(0)
    const click = SFX_META.applause
    expect(found.json().summary).toContain(
      `applause: Applause, people, ${click.seconds} s, peak at ${click.peak} s, ${click.band[0]}–${click.band[1]} Hz`,
    )
    // without words: how to search
    const all = await cli(['guide', 'audio', 'sounds'], dir)
    expect(all.json().summary).toMatch(
      /built-in sounds; search by a word or a category: interface \(/,
    )
  }, 180_000)
})
