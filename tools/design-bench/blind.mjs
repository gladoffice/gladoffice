// SPDX-License-Identifier: Apache-2.0
// node blind.mjs <round> [RUN...]: build the blind folder for the reviewers.
// Every rendered run (default: all runs of the round with a contact sheet) is copied to
// <round>/blind/<ID>/{sheet.png, slide-NN.png} under a random id (one random letter per round,
// three random digits per deck). Writes <round>/blind-key.json ({ID: RUN}) next to the folder,
// never inside it, and the two reviewer prompts <round>/reviewer-{A,B}.txt with the brief, the
// folder and the score files <round>/scores-{a,b}.json filled in. The prompts are reviewers/{A,B}.txt
// for decks and reviewers/{A,B}-poster.txt with FORMAT=poster; BRIEF_LANG (e.g. Chinese) adds a
// sentence after the brief saying the pieces are in that language.
// A deck rendered elsewhere is given as NAME=DIR: DIR holds sheet.png or contact-sheet.png and
// slide-NN.png (or png/slide-NN.png), and the key names it NAME (an older round's blind folder).
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomInt } from 'node:crypto'
import { FORMAT, readBrief, roundDir } from './arms.mjs'

const [round, ...only] = process.argv.slice(2)
if (!round) throw new Error('usage: blind.mjs <round> [RUN...]')
const base = roundDir(round)
const runsDir = join(base, 'runs'),
  blind = join(base, 'blind')
if (existsSync(blind)) throw new Error(`${blind} exists; remove it first or use a new round`)
const runs = only.length
  ? only
  : readdirSync(runsDir)
      .filter((r) => existsSync(join(runsDir, r, 'contact-sheet.png')))
      .sort()
if (!runs.length) throw new Error(`no rendered runs in ${runsDir}`)
if (runs.length > 900) throw new Error('at most 900 decks per round')

const letter = String.fromCharCode(65 + randomInt(26))
const ids = new Set()
while (ids.size < runs.length) ids.add(`${letter}${randomInt(100, 1000)}`)
// The ids are random, so a reviewer listing the folder sees the decks in random order.
const order = [...ids]
const key = {}
runs.forEach((arg, i) => {
  const [run, src] = arg.includes('=') ? arg.split(/=(.*)/s) : [arg, join(runsDir, arg)]
  const id = order[i],
    dst = join(blind, id)
  const sheet = ['contact-sheet.png', 'sheet.png'].map((f) => join(src, f)).find(existsSync)
  const pngs = existsSync(join(src, 'png')) ? join(src, 'png') : src
  const slides = readdirSync(pngs).filter((f) => /^slide-\d+\.png$/.test(f))
  if (!sheet || !slides.length) throw new Error(`${src}: no contact sheet or slides`)
  mkdirSync(dst, { recursive: true })
  copyFileSync(sheet, join(dst, 'sheet.png'))
  for (const f of slides) copyFileSync(join(pngs, f), join(dst, f))
  key[id] = run
})
const sorted = Object.fromEntries(Object.entries(key).sort(([a], [b]) => a.localeCompare(b)))
writeFileSync(join(base, 'blind-key.json'), JSON.stringify(sorted, null, 1) + '\n')

const brief = readBrief().trim()
const here = dirname(fileURLToPath(import.meta.url))
for (const r of ['A', 'B']) {
  const out = join(base, `scores-${r.toLowerCase()}.json`)
  const lang = process.env.BRIEF_LANG
  const items = FORMAT === 'poster' ? 'posters' : 'decks'
  const NOTE = lang
    ? `\n\nAll ${items} are in ${lang}, as the brief asks; judge type, line breaks, punctuation and wording by ${lang} standards.`
    : ''
  const vars = { N: String(runs.length), DIR: blind, OUT: out, BRIEF: brief, NOTE }
  const file = FORMAT === 'deck' ? `${r}.txt` : `${r}-${FORMAT}.txt`
  const text = readFileSync(join(here, 'reviewers', file), 'utf8').replace(
    /\{(N|DIR|OUT|BRIEF|NOTE)\}/g,
    (_, k) => vars[k],
  )
  writeFileSync(join(base, `reviewer-${r}.txt`), text)
}
console.log(
  `${runs.length} decks in ${blind}; key ${join(base, 'blind-key.json')}; prompts ${join(base, 'reviewer-A.txt')}, ${join(base, 'reviewer-B.txt')}`,
)
