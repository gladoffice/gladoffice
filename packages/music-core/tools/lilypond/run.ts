// SPDX-License-Identifier: Apache-2.0
/**
 * Runs an installed LilyPond (an external GPL program we only invoke; nothing of it is
 * bundled) with the event recorder `events.ly`, and reads the MIDI tempo map
 * (docs/spec/music.md, Interchange › Classical and public-domain imports › LilyPond sources).
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readMidi } from '../../src/interchange/midi-smf'
import type { LilyTempo } from './events-to-musicxml'

export const EVENTS_LY = fileURLToPath(new URL('./events.ly', import.meta.url))

export interface LilyPondRun {
  /** the lilypond executable */
  lilypond: string
  /**
   * a relocated LilyPond install (its `usr` directory): sets the library and Guile
   * paths the program needs when it is not installed system-wide
   */
  root?: string
  input: string
  /** an empty directory for the outputs */
  workDir: string
}
export interface LilyPondResult {
  events: string
  /** the rendered MIDI files, one per recorded score, in score order */
  midis: string[]
  log: string
}

function lilypondEnv(root: string | undefined): NodeJS.ProcessEnv {
  if (!root) return process.env
  const libs = ['lib/x86_64-linux-gnu', 'lib64', 'lib']
    .map((l) => join(root, l))
    .filter((p) => existsSync(p))
  const guile = (sub: string): string[] =>
    libs.map((l) => join(l, sub)).filter((p) => existsSync(p))
  return {
    ...process.env,
    LD_LIBRARY_PATH: libs.join(':'),
    GUILE_LOAD_PATH: join(root, 'share', 'guile', '3.0'),
    GUILE_LOAD_COMPILED_PATH: guile(join('guile', '3.0', 'ccache')).join(':'),
    GUILE_AUTO_COMPILE: '0',
  }
}

/** A Scheme string literal. */
const scheme = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

export async function runLilyPond(run: LilyPondRun): Promise<LilyPondResult> {
  const input = resolve(run.input)
  const eventsFile = join(run.workDir, 'events.tsv')
  const args = [
    '-e',
    `(define gladoffice-events-file ${scheme(eventsFile)})`,
    `-dinclude-settings=${EVENTS_LY}`,
    '-dno-print-pages',
    '-I',
    dirname(input),
    '-o',
    join(run.workDir, 'out'),
    input,
  ]
  const { code, log } = await new Promise<{ code: number | null; log: string }>((done, fail) => {
    const child = spawn(run.lilypond, args, { cwd: dirname(input), env: lilypondEnv(run.root) })
    const chunks: Buffer[] = []
    child.stdout.on('data', (c: Buffer) => chunks.push(c))
    child.stderr.on('data', (c: Buffer) => chunks.push(c))
    child.on('error', fail)
    child.on('close', (c) => done({ code: c, log: Buffer.concat(chunks).toString('utf8') }))
  })
  const midis = (await readdir(run.workDir))
    .filter((f) => /\.midi?$/.test(f))
    .sort((a, b) => midiIndex(a) - midiIndex(b) || a.localeCompare(b))
    .map((f) => join(run.workDir, f))
  if (!existsSync(eventsFile) || (code !== 0 && !midis.length))
    throw new Error(`LilyPond failed (exit ${code}):\n${log.split('\n').slice(-20).join('\n')}`)
  return { events: await readFile(eventsFile, 'utf8'), midis, log }
}

/** out.midi → 0, out-2.midi → 2 */
const midiIndex = (name: string): number => Number(/-(\d+)\.midi?$/.exec(name)?.[1] ?? 0)

/** The tempo map of a MIDI file: positions in quarters, quarter notes per minute. */
export function midiTempos(bytes: Uint8Array): LilyTempo[] {
  const midi = readMidi(bytes)
  return midi.events
    .filter((e) => e.meta === 0x51 && e.data.length === 3)
    .sort((a, b) => a.at - b.at)
    .map((e) => {
      const micros = (e.data[0]! << 16) | (e.data[1]! << 8) | e.data[2]!
      return { at: [e.at, midi.ppq] as [number, number], bpm: 60_000_000 / micros }
    })
}
