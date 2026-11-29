// SPDX-License-Identifier: Apache-2.0
// Library candidates for the picture slots of a Dot delivery (packages/templates/IMPORT.md,
// Package T): the CLI's search over the checkout's image library (the in-app agent's
// ranking, packages/templates/src/picture-search.ts), each hit with how many words of the
// slot's query its subject sentence, subject and file name carry. A Bun script (the CLI's
// modules are TypeScript); reads the queries as JSON on stdin, writes the hits as JSON.
//   bun tools/dot-templates/lib/pictures.ts < queries.json > hits.json
// queries: [{ key, query, aspect }]; hits: { [key]: [{ id, kind, aspect, textSide, styles,
// width, height, description, subject, match }] }, best first.
import { join, resolve } from 'node:path'
import { searchLibrary } from '../../../packages/cli/src/formats/pictures.ts'

const ROOT = resolve(import.meta.dir, '..', '..', '..')
const TEMPLATES = join(ROOT, 'packages', 'templates')
const files = {
  img: join(TEMPLATES, 'assets', 'img'),
  index: join(TEMPLATES, 'src', 'library'),
  records: join(TEMPLATES, 'assets', 'library.json'),
  subjects: join(ROOT, 'packages', 'stylepick', 'data', 'subjects.json'),
  lexicon: join(TEMPLATES, 'src', 'search'),
  lexiconShards: join(TEMPLATES, 'src', 'lexicon-shards.json'),
}
const STOP = new Set(['a', 'an', 'the', 'and', 'of', 'on', 'in', 'with', 'at', 'for', 'to', 'by'])
const words = (s: string) =>
  s
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w))

/** The share of the query's words that the picture's text carries (a word, or its stem of 4+ letters). */
function match(query: string, text: string): number {
  const q = words(query)
  if (!q.length) return 0
  const have = words(text)
  const hit = (w: string) =>
    have.some(
      (h) =>
        h === w ||
        (w.length >= 4 && (h.startsWith(w.slice(0, -1)) || (h.length >= 4 && w.startsWith(h)))),
    )
  return q.filter(hit).length / q.length
}

const queries = JSON.parse(await Bun.stdin.text()) as {
  key: string
  query: string
  aspect: number
  kind?: string
}[]
const out: Record<string, unknown[]> = {}
for (const q of queries) {
  const kind =
    q.kind === 'texture' || q.kind === 'pattern' || q.kind === 'graphic' ? q.kind : undefined
  const { pictures } = await searchLibrary(files, q.query, {
    limit: 40,
    aspect: q.aspect,
    ...(kind ? { kind } : {}),
  })
  out[q.key] = pictures.map((p) => ({
    id: p.id,
    kind: p.kind,
    aspect: p.aspect,
    textSide: p.textSide,
    styles: p.styles,
    width: p.width,
    height: p.height,
    description: p.description ?? '',
    subject: p.subject ?? '',
    match: match(
      q.query,
      `${p.description ?? ''} ${p.subject ?? ''} ${p.id.replace(/\.\w+$/, '')}`,
    ),
  }))
}
process.stdout.write(JSON.stringify(out))
