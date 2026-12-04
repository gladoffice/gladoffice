// SPDX-License-Identifier: Apache-2.0
// Approved content sources (docs/spec/assets-sources.md): every music, sound and picture
// provenance record names a source that the spec's tables list, under a licence the row
// allows, and never a CC-BY, share-alike or non-commercial one.
//
//   node tools/check-asset-sources.mjs    check (exit 1 on a problem)
//
// The records read:
//   music    meta.source with its licence (and meta.transcription.others) of
//            packages/music-library/library/pieces/*.gladmusic
//   sound    every `source:` string of packages/music-core/src/**/*.ts (instruments, sound effects)
//   picture  every record of packages/templates/assets/manifest.json
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

const SPEC = 'docs/spec/assets-sources.md'
const PIECES = 'packages/music-library/library/pieces'
const SOUND_SRC = 'packages/music-core/src'
const PICTURES = 'packages/templates/assets/manifest.json'

/** The kind of a spec heading: its first word.
 * @type {[RegExp, string][]} */
const KIND_OF_HEADING = [
  [/^music\b/i, 'music'],
  [/^sounds?\b/i, 'sound'],
  [/^pictures?\b/i, 'picture'],
  [/^3d\b/i, 'model'],
]

const backticked = (cell) => [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1])

/**
 * The sources of the spec's tables: { id, kind, name, licences, recordedAs }. A row is a
 * table row whose first cell is a backticked id, under a heading that names a kind; the
 * columns are Id, Source, Licence, Condition, Recorded as.
 */
export function parseSources(markdown) {
  const sources = []
  let kind = null
  for (const line of markdown.split('\n')) {
    const heading = /^#{2,3}\s+(.+)$/.exec(line)
    if (heading) {
      kind = KIND_OF_HEADING.find(([re]) => re.test(heading[1]))?.[1] ?? null
      continue
    }
    if (!kind || !line.startsWith('|')) continue
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim())
    const id = /^`([a-z0-9-]+)`$/.exec(cells[0] ?? '')?.[1]
    if (!id || cells.length < 5) continue
    sources.push({
      id,
      kind,
      name: cells[1],
      licences: backticked(cells[2]),
      recordedAs: backticked(cells[cells.length - 1]),
    })
  }
  return sources
}

export function readSources(root = repoRoot) {
  return parseSources(readFileSync(join(root, SPEC), 'utf8'))
}

/** A licence label as one of 'cc0' and 'public-domain', else as it is written. */
export function normaliseLicence(text) {
  const t = String(text ?? '').trim()
  if (/\bcc0\b|cc-zero|creative commons 0\b|zero 1\.0/i.test(t)) return 'cc0'
  if (/public[- ]?domain/i.test(t)) return 'public-domain'
  return t
}

const BANNED =
  /\bcc[- ]?by(?:[- ]?(?:sa|nc|nd))*\b|creative commons attribution|share-?alike|non-?commercial|no-?derivatives?|\bby-(?:sa|nc|nd)\b/i

/** The banned licence a text names (CC-BY, share-alike, non-commercial, no-derivatives), or null. */
export function bannedLicence(text) {
  return BANNED.exec(String(text ?? ''))?.[0] ?? null
}

const clip = (text) => (text.length > 110 ? `${text.slice(0, 107)}...` : text)

/**
 * Problems of one `meta.source`-shaped record ({ url, license, edition }) of a score, of the
 * piece `piece`. A "Recorded as" token that is a whole `https://` URL matches only that URL;
 * `piece:<id>` tokens limit the row to those pieces (a one-item approval).
 */
export function checkScoreSource(src, sources, where, piece = where) {
  if (!src || typeof src !== 'object') return [`${where}: no source record`]
  const problems = []
  const url = typeof src.url === 'string' ? src.url : ''
  // a host-and-path token is looked for before any query or fragment, so text there cannot
  // make another row match
  const lowerUrl = url.split(/[?#]/)[0].toLowerCase()
  const exact = sources.some((s) => s.recordedAs.includes(url))
  const matches = (token) =>
    token.startsWith('https://')
      ? url === token
      : !exact && !token.startsWith('piece:') && lowerUrl.includes(token.toLowerCase())
  const found = sources.filter((s) => s.kind === 'music').find((s) => s.recordedAs.some(matches))
  const only = found?.recordedAs.filter((t) => t.startsWith('piece:')).map((t) => t.slice(6))
  if (!found) {
    problems.push(
      `${where}: source ${clip(url || '(no url)')} is not on the approved list (${SPEC}).`,
    )
  } else if (only.length && !only.includes(piece)) {
    problems.push(`${where}: source ${found.id} is approved only for ${only.join(', ')}.`)
  } else {
    if (!found.licences.includes(normaliseLicence(src.license))) {
      problems.push(
        `${where}: licence "${src.license}" is not allowed for ${found.id} (allowed: ${found.licences.join(', ')}).`,
      )
    }
    if (found.id === 'pdmx' && !/musescore\.com\/score\/\d+/.test(url)) {
      problems.push(`${where}: the PDMX score has no MuseScore score id in its url.`)
    }
  }
  const banned = bannedLicence(`${src.license ?? ''} ${src.edition ?? ''}`)
  if (banned) problems.push(`${where}: names a banned licence (${banned}).`)
  return problems
}

/** Problems of one library piece: its source, and each further source of `others`. */
export function checkPiece(id, meta, sources) {
  // the source's URL, its licence and the transcription record beside them
  // (docs/format/gladmusic.md, The song's metadata)
  const source =
    typeof meta?.source === 'string'
      ? {
          url: meta.source,
          license: meta.license ?? meta.licenseText,
          edition: meta.transcription?.edition,
          others: meta.transcription?.others,
        }
      : undefined
  if (source === undefined) {
    return id.startsWith('classical-') ? [`${id}: a classical piece has no meta.source.`] : []
  }
  const problems = checkScoreSource(source, sources, id)
  const others = Array.isArray(source.others) ? source.others : []
  others.forEach((other, i) => {
    problems.push(...checkScoreSource(other, sources, `${id} (others[${i}])`, id))
  })
  return problems
}

/** Problems of one `source` string of an instrument or sound effect. */
export function checkSoundSource(text, sources, where) {
  const problems = []
  const lower = text.toLowerCase()
  const found = sources
    .filter((s) => s.kind === 'sound')
    .some((s) => s.recordedAs.some((token) => lower.includes(token.toLowerCase())))
  if (!found) {
    problems.push(`${where}: source "${clip(text)}" is not on the approved list (${SPEC}).`)
  }
  const banned = bannedLicence(text)
  if (banned) problems.push(`${where}: source "${clip(text)}" names a banned licence (${banned}).`)
  return problems
}

const QUOTED = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/.source
const SOURCE_FIELD = new RegExp(
  `\\bsource\\s*:\\s*((?:${QUOTED})(?:\\s*\\+\\s*(?:${QUOTED}))*)`,
  'g',
)
const QUOTED_PART = new RegExp(QUOTED, 'g')

/** The `source: '…'` string values of TypeScript code (string literals joined with `+` too). */
export function extractSoundSources(code) {
  const texts = []
  for (const match of code.matchAll(SOURCE_FIELD)) {
    const parts = match[1].match(QUOTED_PART) ?? []
    texts.push(parts.map((p) => p.slice(1, -1).replace(/\\(['"`\\])/g, '$1')).join(''))
  }
  return texts
}

/** Problems of one picture record of the manifest. */
export function checkPicture(name, record, sources) {
  const problems = []
  if (record.license !== 'CC0-1.0') {
    problems.push(`${name}: licence "${record.license}" is not CC0-1.0.`)
  }
  const found = sources
    .filter((s) => s.kind === 'picture')
    .find((s) => s.recordedAs.includes(record.method))
  if (!found) {
    problems.push(`${name}: method "${record.method}" is not on the approved list (${SPEC}).`)
  }
  for (const field of ['generator', 'author']) {
    if (typeof record[field] !== 'string' || record[field].trim() === '') {
      problems.push(`${name}: no ${field}.`)
    }
  }
  for (const field of ['source', 'originalSource', 'editSource']) {
    if (typeof record[field] === 'string' && /^[a-z][a-z0-9+.-]*:\/\//i.test(record[field])) {
      problems.push(
        `${name}: ${field} is a URL (${clip(record[field])}), not a path in the package.`,
      )
    }
  }
  const banned = bannedLicence(
    `${record.license ?? ''} ${record.generator ?? ''} ${record.author ?? ''}`,
  )
  if (banned) problems.push(`${name}: names a banned licence (${banned}).`)
  return problems
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else yield path
  }
}

/**
 * Checks every record of the checkout. Returns { problems, counts }, where counts are the
 * records read per kind: a count of zero is itself a problem, so a moved file never passes.
 */
export function checkAll(root = repoRoot) {
  const sources = readSources(root)
  const problems = []
  const counts = { music: 0, sound: 0, picture: 0 }

  const pieceDir = join(root, PIECES)
  for (const name of readdirSync(pieceDir)) {
    if (!name.endsWith('.gladmusic')) continue
    const id = name.slice(0, -'.gladmusic'.length)
    const doc = JSON.parse(readFileSync(join(pieceDir, name), 'utf8'))
    if (doc.meta?.source) counts.music++
    problems.push(...checkPiece(id, doc.meta, sources))
  }

  for (const file of walk(join(root, SOUND_SRC))) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue
    const where = relative(root, file)
    for (const text of extractSoundSources(readFileSync(file, 'utf8'))) {
      counts.sound++
      problems.push(...checkSoundSource(text, sources, where))
    }
  }

  const manifest = JSON.parse(readFileSync(join(root, PICTURES), 'utf8'))
  for (const [name, record] of Object.entries(manifest.assets ?? {})) {
    counts.picture++
    problems.push(...checkPicture(name, record, sources))
  }

  for (const [kind, n] of Object.entries(counts)) {
    if (n === 0) problems.push(`no ${kind} records found: the guard reads nothing.`)
  }
  return { problems, counts, sources }
}

function main() {
  const { problems, counts, sources } = checkAll()
  for (const line of problems) console.error(line)
  if (problems.length > 0) {
    console.error(
      `Asset sources check failed: ${problems.length} problem(s). Every music, sound and picture record names a source listed in ${SPEC}; never CC-BY or CC-BY-SA.`,
    )
    return 1
  }
  console.log(
    `Asset sources OK: ${counts.music} scores, ${counts.sound} sound sources and ${counts.picture} pictures name one of ${sources.length} approved sources.`,
  )
  return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main()
}
