// SPDX-License-Identifier: Apache-2.0
/**
 * Hum to score, phase 1 (docs/spec/music/hum.md › Script): a mono or stereo WAV in, the
 * notes heard printed, and a one-track .gladmusic written for `gladoffice music render`.
 *
 *   bun tools/hum-transcribe.ts hum.wav [--bpm 100] [--time 4/4] [--downbeat 0.5]
 *     [--grid 8|16] [--key "D major"] [--octave 1] [--to-key "C major"] [--out hum.gladmusic]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { readWav } from '@gladoffice/audio-core/wav'
import { serialize, TICKS_PER_QUARTER, type TimeSig } from '@gladoffice/music-core'
import { humScore, transcribeHum } from '@gladoffice/music-core/hum'

const args = process.argv.slice(2)
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`)
  return i < 0 ? undefined : args[i + 1]
}
const input = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'))
if (!input) {
  console.error(
    'usage: bun tools/hum-transcribe.ts <file.wav> [--bpm n] [--time 4/4] [--downbeat s] [--grid 8|16] [--key k] [--octave n] [--to-key k] [--out f]',
  )
  process.exit(2)
}
const wav = readWav(readFileSync(input))
const channels = wav.channels
const mono = new Float32Array(channels[0]!.length)
for (const ch of channels)
  for (let i = 0; i < mono.length; i++) mono[i]! += ch[i]! / channels.length
const [n, d] = (flag('time') ?? '4/4').split('/').map(Number)
const timeSig: TimeSig = [n!, d!]
const started = performance.now()
const result = transcribeHum(mono, wav.sampleRate, {
  timeSig,
  bpm: flag('bpm') ? Number(flag('bpm')) : undefined,
  downbeat: flag('downbeat') ? Number(flag('downbeat')) : undefined,
  grid: flag('grid') === '16' ? 16 : 8,
  key: flag('key'),
  octave: flag('octave') ? Number(flag('octave')) : undefined,
  toKey: flag('to-key'),
})
const ms = performance.now() - started
const names = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B']
const name = (m: number) => `${names[m % 12]}${Math.floor(m / 12) - 1}`
console.log(
  `${basename(input)}: ${(mono.length / wav.sampleRate).toFixed(2)} s analysed in ${ms.toFixed(0)} ms`,
)
console.log(
  `key ${result.key} (sung in ${result.sungKey}, score ${result.keyScore.toFixed(2)}), ${result.bpm} BPM, pickup ${result.pickup / TICKS_PER_QUARTER} beats`,
)
console.log('heard (s):')
for (const note of result.notes)
  console.log(
    `  ${note.start.toFixed(2)}–${note.end.toFixed(2)}  ${name(note.midi).padEnd(4)} ${note.cents >= 0 ? '+' : ''}${note.cents}¢`,
  )
const bar = (timeSig[0] * 4 * TICKS_PER_QUARTER) / timeSig[1]
console.log('written (bar.beat, quarters):')
for (const q of result.quantized)
  console.log(
    `  ${Math.floor(q.startTick / bar) + 1}.${((q.startTick % bar) / TICKS_PER_QUARTER + 1).toFixed(2)}  ${name(q.midi).padEnd(4)} ${q.ticks / TICKS_PER_QUARTER}`,
  )
const out = flag('out')
if (out) {
  writeFileSync(out, serialize(humScore(result, basename(input).replace(/\.[^.]+$/, ''), timeSig)))
  console.log(`wrote ${out}`)
}
