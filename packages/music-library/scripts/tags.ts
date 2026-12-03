// SPDX-License-Identifier: Apache-2.0
/**
 * Piece tags (docs/spec/music-library.md, Tags): `extract` writes labelling batches
 * (what each piece is, the vocabulary and the rules); `apply` checks the labelled batches
 * and writes their tags, and uses they add, into the library files (the tags go to
 * `search.json`).
 *
 *   bun scripts/tags.ts extract --out <dir> [--size 100] [--ids a,b,…]
 *   bun scripts/tags.ts apply <dir>
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { LibraryPiece } from '../src/catalog'
import { STYLE_TAGS, TAGS } from '../src/tags'
import { readIndex, writeIndex } from './library-files'
import { loadLyricsDeliveries } from './names'

/** the uses a piece may carry (the dictionary's `use_<id>`) */
export const USES = [
  'ad',
  'animation',
  'background',
  'event',
  'game',
  'intro',
  'kids',
  'meditation',
  'outro',
  'podcast',
  'product-demo',
  'slides',
  'social-media',
  'study',
  'trailer',
  'video',
  'vlog',
] as const

/** one labelled piece of a batch's answer */
export interface TagLabel {
  id: string
  tags: string[]
  /** uses to add to the piece's own (never removed) */
  addUses?: string[]
}

/** What is wrong with a labelled piece. */
export function labelProblems(label: TagLabel, ids: ReadonlySet<string>): string[] {
  const problems: string[] = []
  if (!ids.has(label.id)) problems.push(`${label.id}: no such piece`)
  if (!Array.isArray(label.tags)) return [...problems, `${label.id}: tags must be a list`]
  for (const tag of label.tags) if (!TAGS.has(tag)) problems.push(`${label.id}: unknown tag ${tag}`)
  if (new Set(label.tags).size !== label.tags.length) problems.push(`${label.id}: a tag twice`)
  if (label.tags.length > 12) problems.push(`${label.id}: more than 12 tags`)
  for (const use of label.addUses ?? [])
    if (!(USES as readonly string[]).includes(use)) problems.push(`${label.id}: unknown use ${use}`)
  return problems
}

/** A piece with its labels: the tags replace its own, the uses join its own. */
export function labelled(piece: LibraryPiece, label: TagLabel): LibraryPiece {
  const uses = [...new Set([...piece.uses, ...(label.addUses ?? [])])]
  return { ...piece, uses, tags: label.tags }
}

function extract(out: string, size: number, only?: Set<string>): void {
  const { catalog, descriptions } = readIndex()
  const styles = new Map(catalog.styles.map((style) => [style.id, style]))
  const pieces = catalog.pieces.filter((piece) => !only || only.has(piece.id))
  mkdirSync(out, { recursive: true })
  const vocabulary = {
    tags: Object.fromEntries([...TAGS].map(([tag, kind]) => [tag, kind])),
    styleTags: STYLE_TAGS,
    uses: USES,
  }
  writeFileSync(join(out, 'vocabulary.json'), `${JSON.stringify(vocabulary, null, 1)}\n`)
  for (let i = 0; i * size < pieces.length; i++) {
    const batch = pieces.slice(i * size, (i + 1) * size).map((piece) => {
      const style = styles.get(piece.style)!
      return {
        id: piece.id,
        name: piece.name,
        style: piece.style,
        styleName: style.name,
        group: style.group,
        places: style.places,
        description: descriptions[piece.id] ?? '',
        moods: piece.moods,
        uses: piece.uses,
        tags: piece.tags ?? [],
        instruments: piece.instruments,
        loop: piece.loop,
        bpm: piece.bpm,
        seconds: piece.seconds,
        key: piece.key,
        meter: piece.meter,
        author: catalog.authors[piece.author] ?? '',
      }
    })
    const name = `batch-${String(i + 1).padStart(3, '0')}`
    writeFileSync(
      join(out, `${name}.in.jsonl`),
      batch.map((p) => JSON.stringify(p)).join('\n') + '\n',
    )
  }
  console.log(`${pieces.length} pieces in ${Math.ceil(pieces.length / size)} batches: ${out}`)
}

function apply(dir: string): void {
  // the lyrics deliveries are checked before anything is written (Lyrics)
  const lyrics = loadLyricsDeliveries()
  const { catalog, descriptions } = readIndex()
  const ids = new Set(catalog.pieces.map((piece) => piece.id))
  const labels = new Map<string, TagLabel>()
  const problems: string[] = []
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith('.out.jsonl')) continue
    for (const line of readFileSync(join(dir, name), 'utf8').split('\n')) {
      if (!line.trim()) continue
      const label = JSON.parse(line) as TagLabel
      problems.push(...labelProblems(label, ids))
      if (labels.has(label.id)) problems.push(`${label.id}: labelled twice`)
      labels.set(label.id, label)
    }
  }
  if (problems.length) throw new Error(`Labels:\n${problems.join('\n')}`)
  const pieces = catalog.pieces.map((piece) => {
    const label = labels.get(piece.id)
    return label ? labelled(piece, label) : piece
  })
  writeIndex(
    { authors: catalog.authors, styles: catalog.styles, pieces },
    descriptions,
    undefined,
    lyrics,
  )
  const missing = catalog.pieces.length - labels.size
  console.log(
    `${labels.size} pieces labelled${missing ? `; ${missing} not in these batches` : ''}.`,
  )
}

if (import.meta.main) {
  const [command, ...rest] = process.argv.slice(2)
  const flag = (name: string) => {
    const at = rest.indexOf(`--${name}`)
    return at < 0 ? undefined : rest[at + 1]
  }
  if (command === 'extract') {
    const out = flag('out')
    if (!out) throw new Error('extract needs --out <dir>')
    const ids = flag('ids')
    extract(out, Number(flag('size') ?? 100), ids ? new Set(ids.split(',')) : undefined)
  } else if (command === 'apply' && rest[0]) apply(rest[0])
  else console.log('bun scripts/tags.ts extract --out <dir> [--size 100] [--ids a,b] | apply <dir>')
}
