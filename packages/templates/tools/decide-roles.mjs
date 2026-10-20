#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Ask Jev (TypeSafe's decision model) the role of every text and image element of the
 * given templates and print where it disagrees with the element's `role`
 * (docs/spec/template-semantics.md, Roles; docs/spec/ai.md, Decisions).
 *   node tools/decide-roles.mjs <template-id…> [--dry-run]
 * The key comes from TYPESAFE_API_KEY or ~/.config/typesafe/key and is never printed.
 * --dry-run prints the first request instead of sending anything (no key needed).
 * Needs Node 22.18 or later: it imports TypeScript sources directly.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JEV_TYPESAFE_URL, callJev } from '../../ai-web/src/jev.ts'
import { MEDIA_ROLES, TEXT_ROLES } from '../../artboard/src/roles.ts'

const TEMPLATES = join(dirname(fileURLToPath(import.meta.url)), '..', 'templates')
const KEY_FILE = join(homedir(), '.config', 'typesafe', 'key')
/** Questions per request; each request repeats the template's element list as state. */
const BATCH = 40

/** Descriptions from template-semantics.md, Roles. */
const ABOUT = {
  title: "The page's main title.",
  subtitle: 'The line that completes or explains the title.',
  eyebrow: 'A short kicker above a title.',
  heading: "A section's title.",
  body: 'Running text: sentences or a paragraph.',
  list: 'Bullets or steps in one box.',
  quote: 'A quotation.',
  attribution: 'Who said a quotation.',
  stat: 'A figure, such as 42% or 3x.',
  'stat-label': 'What a figure measures.',
  date: 'A date.',
  time: 'A time of day.',
  location: 'A place or venue.',
  cta: "A button's text.",
  caption: 'Text that describes a picture.',
  label: 'Any other short label.',
  nav: 'A navigation link.',
  brand: 'The name in a logo lockup or header.',
  contact: 'An address, phone number, email or URL.',
  footer: 'Footer text.',
  price: 'A price.',
  name: "A person's name.",
  'role-title': "A person's job title.",
  'page-number': 'A page or slide number.',
  blank: "A write-in line of underscores, left for the reader's handwriting.",
  picture:
    'A photograph or illustration the user is expected to replace, including an empty photo frame.',
  logo: 'A logo.',
  icon: 'An icon.',
  chart: 'A chart.',
  table: 'A table.',
  video: 'A video.',
  qr: 'A QR code.',
  none: 'Decoration: not content; applying another template replaces it.',
}
const criteria = (roles) =>
  Object.fromEntries([...roles, 'none'].map((role) => [role, ABOUT[role] ?? null]))
const TEXT_CRITERIA = criteria(TEXT_ROLES)
const IMAGE_CRITERIA = criteria(MEDIA_ROLES)

function readKey() {
  const fromEnv = process.env.TYPESAFE_API_KEY?.trim()
  if (fromEnv) return fromEnv
  try {
    const key = readFileSync(KEY_FILE, 'utf8').trim()
    if (key) return key
  } catch {
    /* reported below */
  }
  console.error(
    `No TypeSafe API key. Put it in ${KEY_FILE} (one line) or set TYPESAFE_API_KEY, then run again.`,
  )
  process.exit(1)
}

/** Text and image elements in reading order, groups flattened. */
function elementsOf(template) {
  const found = []
  const walk = (elements, page, group) => {
    for (const element of elements ?? []) {
      if (element.type === 'group') walk(element.children, page, element.id)
      else if (element.type === 'text' || element.type === 'image')
        found.push({ page, group, element })
    }
  }
  template.pages.forEach((page, i) => walk(page.elements, i + 1))
  return found
}

function describe({ page, group, element: e }) {
  return {
    id: e.id,
    page,
    ...(group ? { group } : {}),
    type: e.type,
    ...(e.type === 'text'
      ? { text: String(e.text ?? '').slice(0, 300), fontSize: e.fontSize, fontWeight: e.fontWeight }
      : {}),
    box: [e.x, e.y, e.width, e.height].map((n) => Math.round(n)),
  }
}

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const ids = args.filter((arg) => !arg.startsWith('--'))
if (!ids.length) {
  console.error('Usage: node tools/decide-roles.mjs <template-id…> [--dry-run]')
  process.exit(2)
}
const key = dryRun ? '' : readKey()
let disagreements = 0
for (const id of ids) {
  let template
  try {
    template = JSON.parse(readFileSync(join(TEMPLATES, `${id}.json`), 'utf8'))
  } catch {
    console.error(`${id}: no such template`)
    process.exitCode = 1
    continue
  }
  const items = elementsOf(template)
  const state = {
    template: { id: template.id, name: template.name, category: template.category },
    size: [template.width, template.height],
    elements: items.map(describe),
  }
  for (let start = 0; start < items.length; start += BATCH) {
    const batch = items.slice(start, start + BATCH)
    const questions = Object.fromEntries(
      batch.map(({ page, element }, i) => [
        `e${start + i}`,
        {
          type: 'choice',
          instructions: `Which role does element "${element.id}" on page ${page} have?`,
          criteria: element.type === 'text' ? TEXT_CRITERIA : IMAGE_CRITERIA,
        },
      ]),
    )
    if (dryRun) {
      console.log(JSON.stringify({ url: JEV_TYPESAFE_URL, state, questions }, null, 2))
      process.exit(0)
    }
    let result
    try {
      result = await callJev({ url: JEV_TYPESAFE_URL, apiKey: key, state, questions })
    } catch (error) {
      console.error(`${id}: ${error instanceof Error ? error.message : 'the request failed'}`)
      process.exitCode = 1
      break
    }
    batch.forEach(({ page, element }, i) => {
      const answer = result.answers[`e${start + i}`]
      const current = element.role ?? 'none'
      if (answer.choice === current) return
      disagreements++
      const p = answer.probabilities[answer.choice]
      console.log(
        `${id} page ${page} ${element.id}: role ${current}, Jev ${answer.choice} (p=${p.toFixed(2)}, confidence ${answer.confidence?.toFixed(2) ?? '?'})`,
      )
    })
  }
}
console.log(`${disagreements} disagreement${disagreements === 1 ? '' : 's'}.`)
