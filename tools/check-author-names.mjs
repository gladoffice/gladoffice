// SPDX-License-Identifier: Apache-2.0
// Author names of models (docs/spec/author-names.md): every author, composer or maker field
// that names a Claude model writes it in full, `Claude <Family> <version> <effort>`.
//
//   node tools/check-author-names.mjs    check (exit 1 on a problem)
//
// The records read (the sound effects and instruments are TypeScript: music-core's tests
// check them with the same rule):
//   templates  `author` of packages/templates/templates/*.json
//   pictures   `author` of every record of packages/templates/assets/manifest.json
//   music      the composer (`meta.authors` role composer) of packages/music-library/library/pieces/*.gladmusic, and the
//              authors lists of the library's catalogues
//   svg        `author` of apps/svg/library/index.json and of each bundled asset's metadata
//              (when the pack is fetched), and of apps/svg/samples/samples.json
//   3d         `author` of packages/model-library/scenes.json
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { claudeNameProblem, toolNameProblem } from './author-names.mjs'

export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

const readJson = (root, rel) => JSON.parse(readFileSync(join(root, rel), 'utf8'))
const filesIn = (root, rel, ext) =>
  existsSync(join(root, rel))
    ? readdirSync(join(root, rel))
        .filter((f) => f.endsWith(ext))
        .sort()
    : []

/** Every `{ library, id, author }` the repository holds, by library. */
export function readAuthors(root = repoRoot) {
  const out = []
  const add = (library, id, author) => {
    if (typeof author === 'string') out.push({ library, id, author })
  }
  for (const f of filesIn(root, 'packages/templates/templates', '.json'))
    add('templates', f.slice(0, -5), readJson(root, `packages/templates/templates/${f}`).author)
  const { assets: pictures } = readJson(root, 'packages/templates/assets/manifest.json')
  for (const [id, record] of Object.entries(pictures)) add('pictures', id, record.author)
  const pieces = 'packages/music-library/library/pieces'
  for (const f of filesIn(root, pieces, '.gladmusic')) {
    const text = readFileSync(join(root, pieces, f), 'utf8')
    // the first composer author (docs/format/gladmusic.md, The song's metadata)
    const composer = /\{"name":\s*"((?:[^"\\]|\\.)*)",\s*"role":\s*"composer"\}/.exec(text)
    if (composer) add('music', f.slice(0, -10), JSON.parse(`"${composer[1]}"`))
  }
  // a catalogue's authors list holds names, not pieces: each piece is checked by its id
  // the main catalogue and every shard it names (music-library.md, Served files)
  const library = 'packages/music-library/library/'
  const main = existsSync(join(root, library, 'catalog.json'))
    ? readJson(root, `${library}catalog.json`)
    : { shards: [] }
  for (const rel of [
    `${library}catalog.json`,
    ...(main.shards ?? []).map((shard) => `${library}${shard.path}catalog.json`),
  ]) {
    if (!existsSync(join(root, rel))) continue
    const { authors, pieces: entries } = readJson(root, rel)
    for (const piece of entries) add('music', piece.id, authors[piece.author])
  }
  const svgIndex = 'apps/svg/library/index.json'
  if (existsSync(join(root, svgIndex))) {
    const { assets } = readJson(root, svgIndex)
    for (const asset of Array.isArray(assets) ? assets : Object.values(assets))
      add('svg', asset.id, asset.author)
    for (const f of filesIn(root, 'apps/svg/library/bundles', '.json'))
      for (const [id, svg] of Object.entries(
        readJson(root, `apps/svg/library/bundles/${f}`).assets,
      )) {
        const author = /"author":"((?:[^"\\]|\\.)*)"/.exec(svg)
        if (author) add('svg', id, JSON.parse(`"${author[1]}"`))
      }
  }
  for (const sample of readJson(root, 'apps/svg/samples/samples.json').samples ?? [])
    add('svg samples', sample.id, sample.author)
  for (const scene of readJson(root, 'packages/model-library/scenes.json').scenes ?? [])
    add('3d', scene.id, scene.author)
  return out
}

/** Every problem, as `<library> <id>: <reason>`, and the counts read by library. */
export function checkAll(root = repoRoot) {
  const problems = []
  const counts = {}
  for (const { library, id, author } of readAuthors(root)) {
    counts[library] = (counts[library] ?? 0) + 1
    const problem = claudeNameProblem(author) ?? toolNameProblem(author)
    if (problem) problems.push(`${library} ${id}: "${author}": ${problem}`)
  }
  return { problems: [...new Set(problems)], counts }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { problems, counts } = checkAll()
  for (const p of problems) console.error(p)
  console.log(
    `${problems.length ? 'FAIL' : 'OK'}: author names (${Object.entries(counts)
      .map(([k, v]) => `${k} ${v}`)
      .join(', ')})`,
  )
  process.exit(problems.length ? 1 : 0)
}
