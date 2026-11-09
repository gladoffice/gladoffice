// SPDX-License-Identifier: Apache-2.0
// Arms of the design-guide benchmark (README.md). An arm is the design text appended to the
// system message: N has none, OURS is DESIGN_GUIDE and RULES the short DESIGN_RULES read from the app at run time, and every
// other arm is a file arms/<ARM>.md (our variants, committed) or arms/third-party/<ARM>.md
// (other projects' prompts, kept local; arms/SOURCES.md says how to rebuild them).
// CLI: node arms.mjs           list the arms and their sizes
//      node arms.mjs <ARM>     print one arm's text
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '../..')
const DIRS = [join(HERE, 'arms'), join(HERE, 'arms/third-party')]

// FORMAT picks what is made: a deck (default; every round before r42) or poster, one 1080×1350
// page. It sets the defaults of SYSTEM, W, H, MIN_SLIDES and the reviewer prompts (blind.mjs).
const FORMATS = {
  deck: {
    system:
      'You are a presentation designer. Answer with one complete self-contained HTML file and nothing else: each slide is a 1920×1080 <section class="slide">, stacked vertically. No JavaScript. You may load Google Fonts.',
    w: 1920,
    h: 1080,
    minSlides: 6,
  },
  poster: {
    system:
      'You are a poster designer. Answer with one complete self-contained HTML file and nothing else: the poster is one 1080×1350 <section class="slide">. No JavaScript. You may load Google Fonts.',
    w: 1080,
    h: 1350,
    minSlides: 1,
  },
}
export const FORMAT = process.env.FORMAT || 'deck'
if (!FORMATS[FORMAT]) throw new Error(`FORMAT must be ${Object.keys(FORMATS).join(' or ')}`)
const F = FORMATS[FORMAT]
export const SYSTEM = process.env.SYSTEM || F.system
export const W = +(process.env.W || F.w),
  H = +(process.env.H || F.h)
export const MIN_SLIDES = +(process.env.MIN_SLIDES || F.minSlides)

/** Where a round's runs, renders, blind folder, key and scores live. */
export function roundDir(round) {
  if (!round || /[/\\]/.test(round)) throw new Error(`bad round name: ${round}`)
  return join(process.env.DESIGN_BENCH_OUT || resolve(ROOT, '../tmp/design-bench'), round)
}

export const readBrief = () =>
  readFileSync(process.env.BRIEF || join(HERE, 'briefs/brief.txt'), 'utf8')

/** Run ids are the arm plus the slot number, with "_" when the arm has a digit: OURS2, V1c_3. */
export const runId = (arm, n) => `${arm}${/\d/.test(arm) ? '_' : ''}${n}`
export const armOf = (run) => run.replace(/_?\d+$/, '')

export function listArms() {
  const files = DIRS.flatMap((dir) =>
    existsSync(dir)
      ? readdirSync(dir).filter((f) => /^[A-Z][A-Za-z0-9]*\.md$/.test(f) && f !== 'SOURCES.md')
      : [],
  )
  return ['N', 'OURS', 'RULES', ...files.map((f) => f.slice(0, -3)).sort()]
}

export async function armText(arm) {
  if (arm === 'N') return ''
  if (arm === 'OURS')
    return (await import(join(ROOT, 'packages/artboard/src/agent/design-guide.ts'))).DESIGN_GUIDE
  // the short rules as the styles site sends them: DESIGN_RULES without its pointer line
  if (arm === 'RULES')
    return (await import(join(ROOT, 'packages/artboard/src/agent/design-rules.ts'))).DESIGN_RULES.split(
      '\n',
    )
      .slice(1)
      .join('\n')
      .trim()
  const file = DIRS.map((dir) => join(dir, `${arm}.md`)).find(existsSync)
  if (!file) throw new Error(`unknown arm ${arm}; arms: ${listArms().join(', ')}`)
  return readFileSync(file, 'utf8').replace(/^<!-- SPDX-License-Identifier: Apache-2.0 -->\n\n/, '')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const arm = process.argv[2]
  if (arm) process.stdout.write(await armText(arm))
  else
    for (const a of listArms())
      console.log(a.padEnd(8), Buffer.byteLength(await armText(a)), 'bytes')
}
