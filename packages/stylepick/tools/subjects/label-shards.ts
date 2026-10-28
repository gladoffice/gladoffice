// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/subjects/label-shards.ts <work dir> [shards] — prepares Codex labelling for the
 * template pictures that have no subject yet in data/picture-subjects.json: `shard-NN.tsv`
 * (`<name>\t<text>`), `task-NN.md` and `subject-list.txt`, and prints one command per shard.
 * Run them in parallel; then `bun tools/subjects/build-picture-subjects.ts <work dir>` merges and
 * checks the results.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SubjectData } from '../../src/picker/subjects'
import { ROOT, readJson } from '../lib/data'

/** What a picture's subject is read from: its "Subject" sentence, else prompt or description. */
export function subjectText(a: { prompt?: string; description?: string; kind?: string }): string {
  const p = a.prompt ?? ''
  const m = /Subject(?: and medium)?:\s*(.+?)(?:\.\s|\n|$)/.exec(p)
  if (m) return `Subject: ${m[1]!.slice(0, 300)}`
  if (p) return `Prompt: ${p.replace(/\s+/g, ' ').slice(0, 400)}`
  return `Description: ${(a.description ?? a.kind ?? '').slice(0, 300)}`
}

const TASK = `# Codex task: label pictures with one subject each (shard NN)

Do this yourself, as gpt-6-astra at reasoning effort xhigh. Do not delegate or spawn other agents.

Input: WORK/shard-NN.tsv — one picture per line: \`<file name>\\t<text>\`, the picture's "Subject:" sentence, or else the start of its generation prompt, or a short description. Most pictures were made for document templates (cards, posters, decks, websites): still lifes, scenes, decorative pieces.

Subject list (exactly one id per picture): WORK/subject-list.txt.

Rules:
- The subject a person searching a picture library would file it under: the main thing shown, not the colours or the art style.
- Mostly decorative pieces (borders, frames, corners, garlands) → \`abstract/frames-borders\`; plain backgrounds, washes, grain → \`abstract/texture-pattern\`; pure shapes → \`abstract/geometric\` or \`abstract/organic\`; a tabletop of mixed objects with no clear theme → \`home/still-life\`.
- Only ids from the list, spelled exactly.

Output: write WORK/shard-NN.json, \`{ "<file name>": "<subject id>", … }\`, every input name exactly once, and nothing else. Write no other file. Do not commit. Check that the key count equals the line count and every value is in the list.
`

if (import.meta.main) {
  const work = process.argv[2]!
  const shards = Number(process.argv[3] ?? 10)
  mkdirSync(work, { recursive: true })
  const data = readJson<SubjectData>('data/subjects.json')
  writeFileSync(
    join(work, 'subject-list.txt'),
    data.groups
      .flatMap((g) =>
        g.subjects.map(
          (s) =>
            `${s.id}  (${g.name.en} › ${s.name.en}; e.g. ${s.keywords.slice(0, 8).join(', ')})`,
        ),
      )
      .join('\n') + '\n',
  )
  const done = existsSync(join(ROOT, 'data/picture-subjects.json'))
    ? readJson<Record<string, string>>('data/picture-subjects.json')
    : {}
  const assets = readJson<{
    assets: Record<
      string,
      { origin?: string; derivedFrom?: string; prompt?: string; description?: string; kind?: string }
    >
  }>('../templates/assets/manifest.json').assets
  // a cut-out whose source is a picture takes the source's subject (build-picture-subjects.ts)
  const todo = Object.keys(assets)
    .filter((n) => assets[n]!.origin !== 'stylepick' && !done[n])
    .filter((n) => !(assets[n]!.derivedFrom && assets[n]!.derivedFrom! in assets))
    .sort()
  const size = Math.ceil(todo.length / shards) || 1
  for (let i = 0; i * size < todo.length; i++) {
    const nn = String(i).padStart(2, '0')
    const lines = todo
      .slice(i * size, (i + 1) * size)
      .map((n) => `${n}\t${subjectText(assets[n]!).replace(/[\t\n]/g, ' ')}`)
    writeFileSync(join(work, `shard-${nn}.tsv`), lines.join('\n') + '\n')
    writeFileSync(join(work, `task-${nn}.md`), TASK.replace(/WORK/g, work).replace(/NN/g, nn))
    console.log(
      `codex exec --cd ${join(ROOT, '../..')} --dangerously-bypass-approvals-and-sandbox -m gpt-6-astra -c model_reasoning_effort="xhigh" "$(cat ${join(work, `task-${nn}.md`)})" < /dev/null > ${join(work, `log-${nn}.txt`)} 2>&1 &`,
    )
  }
  console.log(`${todo.length} pictures without a subject`)
}
