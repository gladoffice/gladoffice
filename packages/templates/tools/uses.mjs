#!/usr/bin/env node
// SPDX-License-Identifier: MIT
/**
 * Labels templates with their uses (docs/spec/template-semantics.md, Uses).
 *
 *   node tools/uses.mjs prepare --out <dir> [--ids <file>] [--size 400]
 *       shards of the templates named in <file> (one id per line), or of every template
 *       without `uses`: <dir>/uses-NN/{input.jsonl, vocab.txt, prompt.md}; run Codex in each
 *       (`codex exec -m gpt-6-astra -c model_reasoning_effort=xhigh -s workspace-write
 *       --skip-git-repo-check -C <shard> "$(cat <shard>/prompt.md)"`), which writes output.jsonl
 *   node tools/uses.mjs apply <labels.jsonl>…
 *       checks every line (`{ "id", "u" }` or `{ "id", "uses" }`) and writes `uses` into the
 *       templates; nothing is written when a line is wrong
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readUses } from '../scripts/use-names.mjs'
import { labelInput, labelProblems, setUsesText, vocabularyText } from './uses-core.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(ROOT, 'templates')
const [command, ...args] = process.argv.slice(2)
const flag = (name) => {
  const at = args.indexOf(name)
  return at >= 0 ? args[at + 1] : undefined
}
const fileOf = (id) => join(dir, `${id}.json`)
const ids = new Set(
  readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => f.slice(0, -5)),
)

if (command === 'prepare') {
  const out = flag('--out')
  if (!out) throw new Error('prepare needs --out <dir>')
  const size = Number(flag('--size') ?? 400)
  const listed = flag('--ids')
  const chosen = listed
    ? readFileSync(listed, 'utf8').split(/\s+/).filter(Boolean)
    : [...ids].sort().filter((id) => !('uses' in JSON.parse(readFileSync(fileOf(id), 'utf8'))))
  const unknown = chosen.filter((id) => !ids.has(id))
  if (unknown.length) throw new Error(`unknown templates: ${unknown.join(', ')}`)
  const vocab = vocabularyText(readUses())
  const prompt = readFileSync(join(ROOT, 'tools', 'delivery', 'prompts', 'uses.md'), 'utf8')
  let n = 0
  for (let at = 0; at < chosen.length; at += size, n++) {
    const shard = join(out, `uses-${String(n).padStart(2, '0')}`)
    mkdirSync(shard, { recursive: true })
    const rows = chosen
      .slice(at, at + size)
      .map((id) => JSON.stringify(labelInput(JSON.parse(readFileSync(fileOf(id), 'utf8')))))
    writeFileSync(join(shard, 'input.jsonl'), `${rows.join('\n')}\n`)
    writeFileSync(join(shard, 'vocab.txt'), vocab)
    writeFileSync(join(shard, 'prompt.md'), prompt)
  }
  console.log(`✓ ${chosen.length} templates in ${n} shard(s) under ${out}`)
} else if (command === 'apply') {
  if (!args.length) throw new Error('apply needs one or more labels files')
  const rows = args.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line)),
  )
  const errors = labelProblems(rows, ids, new Set(readUses().map((u) => u.id)))
  if (errors.length) {
    console.error(`✗ ${errors.length} problem(s):\n  ${errors.join('\n  ')}`)
    process.exit(1)
  }
  let changed = 0
  for (const row of rows) {
    const file = fileOf(row.id)
    const text = readFileSync(file, 'utf8')
    const next = setUsesText(text, row.uses ?? row.u)
    if (next !== text) {
      writeFileSync(file, next)
      changed++
    }
  }
  console.log(`✓ ${rows.length} labels, ${changed} template(s) changed`)
} else {
  console.error(
    'usage: node tools/uses.mjs prepare --out <dir> [--ids <file>] [--size 400] | apply <labels.jsonl>…',
  )
  process.exit(2)
}
