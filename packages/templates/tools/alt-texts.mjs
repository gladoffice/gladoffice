// SPDX-License-Identifier: MIT
/**
 * Prepare alt-text labelling shards or apply reviewed labels to website templates.
 *
 *   node tools/alt-texts.mjs prepare --out <dir> [--size 600]
 *   node tools/alt-texts.mjs apply <output.jsonl>…
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { readFamilies, TEMPLATES_ROOT } from '../scripts/build-translations.mjs'
import { applyAltTexts, prepareAltTexts } from './alt-texts-core.mjs'
import { shardName } from './delivery/jobs-core.mjs'

const PROMPT = `# Write alt text for website template pictures

Read \`input.jsonl\` and write \`output.jsonl\` in this shard's folder. Return one JSON object
per line with the original \`t\`, \`p\` and \`e\` and the new \`alt\`. Include every input row
exactly once.

Write one non-empty line of alt text per picture in the row's \`lang\`, at most 125 characters.
Use the generation prompt to describe what the picture shows as it serves the page. Use the
heading and caption for context when present. If \`link\` names a destination, name that
destination in the alt text.

Skip “image of” and “picture of” openings and their equivalents in other languages. Use brand
names only when supplied. Write the alt text without quotation marks.
`

function writeRows(file, rows) {
  writeFileSync(file, rows.length ? `${rows.map((row) => JSON.stringify(row)).join('\n')}\n` : '')
}

function readRows(file) {
  return readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((line, index) => {
      if (!line.trim()) return []
      try {
        return [JSON.parse(line)]
      } catch (error) {
        throw new Error(`${file}:${index + 1}: invalid JSON: ${error.message}`, { cause: error })
      }
    })
}

/** @param {string[]} argv */
export function runAltTexts(argv, root = TEMPLATES_ROOT) {
  const [command, ...args] = argv
  const dir = join(root, 'templates')
  const fileOf = (id) => join(dir, `${id}.json`)
  const ids = new Set(
    readdirSync(dir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => file.slice(0, -5)),
  )
  if (command === 'prepare') {
    const { values } = parseArgs({
      args,
      options: { out: { type: 'string' }, size: { type: 'string' } },
    })
    if (!values.out) throw new Error('prepare needs --out <dir>')
    const manifest = JSON.parse(readFileSync(join(root, 'assets', 'manifest.json'), 'utf8')).assets
    const templates = (function* () {
      for (const id of ids) yield JSON.parse(readFileSync(fileOf(id), 'utf8'))
    })()
    const { shards, noPrompt, languages, total, withPrompt } = prepareAltTexts(templates, {
      manifest,
      families: readFamilies(),
      size: Number(values.size ?? 600),
    })
    mkdirSync(values.out, { recursive: true })
    for (const [index, rows] of shards.entries()) {
      const shard = join(values.out, shardName('alt', index))
      mkdirSync(shard, { recursive: true })
      writeRows(join(shard, 'input.jsonl'), rows)
      writeFileSync(join(shard, 'prompt.md'), PROMPT)
    }
    writeRows(join(values.out, 'no-prompt.jsonl'), noPrompt)
    const summary = {
      total,
      withPrompt,
      withoutPrompt: noPrompt.length,
      shards: shards.length,
      languages: languages.length,
    }
    console.log(JSON.stringify(summary))
    return summary
  }
  if (command === 'apply') {
    if (!args.length) throw new Error('apply needs one or more JSONL label files')
    const rows = args.flatMap(readRows)
    const sources = new Map()
    for (const row of rows) {
      const id = row?.t
      if (ids.has(id) && !sources.has(id)) sources.set(id, readFileSync(fileOf(id), 'utf8'))
    }
    const changes = applyAltTexts(sources, rows)
    for (const [id, text] of changes) writeFileSync(fileOf(id), text)
    console.log(`${rows.length} labels, ${changes.size} templates changed`)
    return { changed: changes.size }
  }
  throw new Error(
    'Usage: node tools/alt-texts.mjs prepare --out <dir> [--size 600] | apply <output.jsonl>…',
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    runAltTexts(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
