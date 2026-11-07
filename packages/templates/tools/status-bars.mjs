// SPDX-License-Identifier: MIT
// Reorder only phone chrome hidden by the header ground, using browser critic findings.
// node tools/status-bars.mjs --findings <critique.json> [--write]
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { jsonSpans } from './images/shape-pictures-core.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const member = (node, key) => node.entries.find((e) => e.key === key)?.node

/** Templates other jobs own: ids ending in g32… or g33…, and the ids in status-bars-reserved.json. */
export function reservedTemplate(id, reserved) {
  return /-g3[23]\d*$/.test(id) || reserved.includes(id)
}

/** Only phone chrome at the top edge; a status badge elsewhere is ordinary content. */
export function statusBarIssue(issue, template) {
  if (!issue.message.includes('is hidden under') || issue.box[1] >= 60) return false
  const path = pathTo(template.pages[issue.page].elements, issue.ids[0])
  let el = template.pages[issue.page].elements
  for (const step of path) el = el[step]
  return el.chrome === 'status-bar'
}

function pathTo(elements, id, path = []) {
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i]
    if (el.id === id) return [...path, i]
    if (el.type === 'group') {
      const found = pathTo(el.children, id, [...path, i, 'children'])
      if (found) return found
    }
  }
}

export function repairStatusBars(source, issues) {
  for (const issue of issues.filter((issue) => statusBarIssue(issue, JSON.parse(source)))) {
    const t = JSON.parse(source)
    const page = t.pages[issue.page]
    const textPath = pathTo(page.elements, issue.ids[0])
    const groundPath = pathTo(page.elements, issue.ids[1])
    let depth = 0
    while (textPath[depth] === groundPath[depth]) depth++
    if (groundPath[depth] <= textPath[depth]) continue
    let array = member(member(jsonSpans(source), 'pages').items[issue.page], 'elements')
    let elements = page.elements
    for (let i = 0; i < depth; i += 2) {
      array = member(array.items[textPath[i]], 'children')
      elements = elements[textPath[i]].children
    }
    const chrome = (el) =>
      el.chrome === 'status-bar' ||
      (el.type === 'group' && el.children.length > 0 && el.children.every(chrome))
    const moves = elements.map((el, i) => chrome(el) || i === textPath[depth])
    const items = array.items
    // Copy raw nodes into existing slots; all other bytes keep their formatting.
    const raw = items.map((n) => source.slice(n.start, n.end))
    const values = [...raw.filter((_, i) => !moves[i]), ...raw.filter((_, i) => moves[i])]
    for (let i = items.length - 1; i >= 0; i--)
      source = source.slice(0, items[i].start) + values[i] + source.slice(items[i].end)
  }
  return source
}

function main() {
  const args = process.argv.slice(2)
  const flag = (name) => args[args.indexOf(name) + 1]
  if (!args.includes('--findings'))
    throw new Error('Use --findings <browser-critic.json> [--write]')
  const findings = JSON.parse(readFileSync(flag('--findings'), 'utf8'))
  const templates = args.includes('--templates') ? flag('--templates') : join(root, 'templates')
  const reserved = JSON.parse(readFileSync(join(root, 'tools/status-bars-reserved.json'), 'utf8'))
  let changed = 0
  const skipped = []
  for (const [id, { issues }] of Object.entries(findings)) {
    if (reservedTemplate(id, reserved)) {
      skipped.push(id)
      continue
    }
    const file = join(templates, id + '.json')
    const source = readFileSync(file, 'utf8')
    if (!issues.some((issue) => statusBarIssue(issue, JSON.parse(source)))) continue
    const output = repairStatusBars(source, issues)
    if (source === output) continue
    changed++
    console.log(`${args.includes('--write') ? 'write' : 'preview'} ${id}`)
    if (args.includes('--write')) writeFileSync(file, output)
  }
  console.log(JSON.stringify({ changed, skipped }))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
