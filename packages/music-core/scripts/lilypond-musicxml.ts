// SPDX-License-Identifier: Apache-2.0
/**
 * LilyPond source → MusicXML through LilyPond's own interpretation of the music
 * (docs/spec/music.md, Interchange › Classical and public-domain imports › LilyPond sources).
 *
 *   bun scripts/lilypond-musicxml.ts --lilypond <bin> [--lilypond-root <usr>] [--midi <rendered.mid>]
 *     [--score <n>] [--title <text>] [--events <events.tsv>] [--rendered-midi <file.midi>]
 *     <input.ly> --out <file.musicxml>
 *
 * LilyPond is an external program that must be installed; nothing of it is bundled.
 * The tempo map comes from `--midi` when given, else from the MIDI file this run renders.
 * The converter's report is printed as JSON lines.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, join } from 'node:path'
import { eventsToMusicXml, lilyScores } from '../tools/lilypond/events-to-musicxml'
import { midiTempos, runLilyPond } from '../tools/lilypond/run'

const options: Record<string, string> = {}
const inputs: string[] = []
const args = process.argv.slice(2)
const valued = [
  '--lilypond',
  '--lilypond-root',
  '--midi',
  '--score',
  '--title',
  '--events',
  '--rendered-midi',
  '--out',
]
for (let i = 0; i < args.length; i++) {
  const arg = args[i]!
  if (valued.includes(arg)) {
    const v = args[++i]
    if (v === undefined) throw new Error(`${arg} needs a value`)
    options[arg.slice(2)] = v
  } else if (arg.startsWith('--')) throw new Error(`Unknown option: ${arg}`)
  else inputs.push(arg)
}
const lilypond = options.lilypond ?? process.env.GLADOFFICE_LILYPOND
const input = inputs[0]
if (!lilypond || !input || !options.out || inputs.length > 1) {
  console.error(
    'Usage: bun scripts/lilypond-musicxml.ts --lilypond <bin> [--lilypond-root <usr>] [--midi <rendered.mid>] [--score <n>] [--title <text>] [--events <events.tsv>] [--rendered-midi <file.midi>] <input.ly> --out <file.musicxml>',
  )
  process.exit(1)
}

const workDir = await mkdtemp(join(tmpdir(), 'gladoffice-lilypond-'))
try {
  const run = await runLilyPond({
    lilypond,
    root: options['lilypond-root'] ?? process.env.GLADOFFICE_LILYPOND_ROOT,
    input,
    workDir,
  })
  const scores = lilyScores(run.events)
  const score =
    options.score !== undefined
      ? Number(options.score)
      : Math.max(
          0,
          scores.findIndex((s) => s.notes > 0),
        )
  if (!scores[score]) throw new Error(`score ${score} was not recorded (${scores.length} scores)`)
  const midi = options.midi ?? run.midis[score]
  const tempos = midi ? midiTempos(new Uint8Array(await readFile(midi))) : undefined
  const result = eventsToMusicXml(run.events, {
    score,
    tempos,
    title: options.title ?? basename(input, extname(input)),
  })
  await mkdir(dirname(options.out), { recursive: true })
  await writeFile(options.out, result.xml)
  if (options.events) await writeFile(options.events, run.events)
  if (options['rendered-midi'] && run.midis[score])
    await copyFile(run.midis[score], options['rendered-midi'])
  for (const note of result.report) console.log(JSON.stringify({ file: input, ...note }))
} catch (error) {
  console.error(`${input}: ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  await rm(workDir, { recursive: true, force: true })
}
