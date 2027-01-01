// SPDX-License-Identifier: Apache-2.0
// The built copies of the packed files against their pins in packs.json
// (docs/spec/architecture.md, Large files outside git), split out of tools/check-web-build.mjs.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { groupOf } from '../packs/packs-lib.mjs'
import { isOptional } from '../packs/optional.mjs'
import { OFFLINE_THUMB_SITE, pictureSite } from '../../packages/templates/scripts/picture-sites.mjs'

const OFFLINE_THUMBS = 'packages/templates/assets/img/offline-thumb/'

/** names shown in a message before "and N more" */
const SHOWN = 12

/**
 * Each packed folder the build copies as it is, with the folders its files may be in
 * (`to`, one per site) and whether every file is hashed (`hashAll`) or only JSON files.
 * The speech files and the AI fill model are left out: the build gzips or moves them into
 * hashed folders.
 */
function packedOutputs(dist, report) {
  const beside = (name) => resolve(dist, '..', name)
  const templates = report.templateSite ? beside('dist-tmpl') : resolve(dist, 'templates')
  const pictureSites = (report.pictureSites ?? []).map((_, n) =>
    beside(n ? `dist-img${n}` : 'dist-img'),
  )
  // a report from before 2026-11-19 names one font site, fontSite
  const fontSites = (report.fontSites ?? (report.fontSite ? [report.fontSite] : [])).map((_, n) =>
    beside(n ? `dist-font${n}` : 'dist-font'),
  )
  return [
    { folder: 'apps/svg/library/', to: [resolve(templates, 'svg', 'library')], hashAll: true },
    { folder: 'packages/model-library/files/', to: [resolve(templates, 'models')], hashAll: true },
    { folder: 'packages/geo/files/', to: [resolve(templates, 'geo')], hashAll: true },
    {
      folder: 'packages/templates/assets/motion/',
      to: [resolve(templates, 'motion')],
      hashAll: true,
    },
    {
      folder: 'packages/music-library/library/scores/',
      to: [
        resolve(report.musicSite ? beside('dist-music') : resolve(templates, 'music'), 'scores'),
      ],
      hashAll: true,
    },
    {
      folder: 'packages/fonts/hosted/',
      to: fontSites.length ? fontSites : [resolve(dist, 'fonts')],
      hashAll: false,
    },
    // only a build with font sites serves the desktop app's dictionaries
    ...(fontSites.length
      ? [{ folder: 'packages/fonts/dict/', to: [resolve(fontSites[0], 'dict')], hashAll: true }]
      : []),
    {
      folder: OFFLINE_THUMBS,
      to: [beside(`dist-img${OFFLINE_THUMB_SITE}/thumb`)],
      hashAll: false,
      // only a build that lists their site has them
      skip: report.sparse === true || !pictureSites[OFFLINE_THUMB_SITE],
    },
    {
      folder: 'packages/templates/assets/img/',
      except: OFFLINE_THUMBS,
      to: pictureSites.length ? pictureSites : [resolve(templates, 'img')],
      // the app asks the site the picture's name gives, a thumbnail its picture's site
      site: pictureSites.length ? (inside) => pictureSite(inside.split('/').pop()) : undefined,
      hashAll: false,
      skip: report.sparse === true,
    },
  ]
}

const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex')

/** `paths`, at most SHOWN of them, as one list */
const list = (paths) =>
  paths.slice(0, SHOWN).join(', ') +
  (paths.length > SHOWN ? ` and ${paths.length - SHOWN} more` : '')

/**
 * The fetch command for `groups`: from GLADOFFICE_ASSET_PACKS's copy when it names one, else
 * with a hint for a local copy of the release packs (an optional group's pack may not be
 * published yet).
 */
function fetchCommand(groups) {
  const from = process.env.GLADOFFICE_ASSET_PACKS
  const quoted = from && /[^\w@%+=:,./\\-]/.test(from) ? JSON.stringify(from) : from
  const command = `node tools/packs/packs.mjs fetch --replace${from ? ` --from ${quoted}` : ''} --group ${groups.join(',')}`
  return from
    ? `\`${command}\``
    : `\`${command}\` (with \`--from <dir>\` for a local copy of the release packs)`
}

/** the name the build lists a gzipped model under (apps/web/config/heavy-files.ts) */
const gzippedDownload = (rel) =>
  rel.replace(/^packages\/(\w+)\/files\//, '$1/').replace(/\.gz$/, '')

/** the names of the models the build lists as downloaded on their own */
function downloadedModels(dist) {
  const cutout = resolve(dist, 'cutout')
  const lists = (existsSync(cutout) ? readdirSync(cutout) : [])
    .map((hash) => resolve(cutout, hash, 'downloads.json'))
    .filter((path) => existsSync(path))
  return new Set(lists.flatMap((path) => Object.keys(JSON.parse(readFileSync(path, 'utf8')))))
}

/**
 * Errors for the build's copies of pinned files (`pins`: packs.json's `files`) that are
 * missing or differ from their pin: size for every file, SHA-256 for the folders hashed
 * whole and for JSON files. An optional group's folder the build did not write at all is
 * skipped (its pack is not published yet; the build warned). `checked`: files compared;
 * `hashed`: of them, files hashed.
 * @param {{ dist: string, report: Record<string, any>, pins: Record<string, [string, number, string]>, deploy?: boolean }} options
 */
export function packedCopyErrors({ dist, report, pins, deploy = false }) {
  const outputs = packedOutputs(dist, report)
  const shown = (path) => relative(resolve(dist, '..'), path).replaceAll('\\', '/')
  const missing = []
  const differ = []
  const groups = new Set()
  let checked = 0
  let hashed = 0
  for (const output of outputs) {
    if (output.skip) continue
    // a deploy ships every pinned pack: "optional" is for builds that do not fetch them all
    if (!deploy && isOptional(output.folder) && !output.to.some((folder) => existsSync(folder)))
      continue
    for (const [rel, [hash, size]] of Object.entries(pins)) {
      if (!rel.startsWith(output.folder) || (output.except && rel.startsWith(output.except)))
        continue
      const inside = rel.slice(output.folder.length)
      // the empty placeholder that keeps the folder in a pack: the build copies pictures only
      if (inside.split('/').pop() === '.gitkeep') continue
      checked++
      // one stat a file: on its own site, else the first site that has it
      const sites = output.site ? [output.to[output.site(inside)]].filter(Boolean) : output.to
      let copy = ''
      let stat
      for (const folder of sites) {
        copy = `${folder}/${inside}`
        stat = statSync(copy, { throwIfNoEntry: false })
        if (stat) break
      }
      if (!stat) {
        missing.push(
          sites.length ? shown(`${sites[0]}/${inside}`) : `${inside} (its site is not built)`,
        )
        groups.add(groupOf(rel))
        continue
      }
      let same = stat.size === size
      if (same && (output.hashAll || rel.endsWith('.json'))) {
        hashed++
        same = sha256(copy) === hash
      }
      if (!same) {
        differ.push(shown(copy))
        groups.add(groupOf(rel))
      }
    }
  }
  const errors = []
  const pinnedIn = (folder) => Object.keys(pins).filter((rel) => rel.startsWith(folder))
  // gzipped into a folder named by its content, so only its presence is checked
  if (deploy && pinnedIn('packages/tts/files/').length && !existsSync(resolve(dist, 'tts')))
    errors.push(
      `The build has no speech files (dist/tts/), which packs.json pins. Run ${fetchCommand(['tts'])} and rebuild.`,
    )
  // cut into pieces, which the desktop app downloads from the web app's own site: every build
  // lists them
  const downloads = deploy ? downloadedModels(dist) : new Set()
  if (
    deploy &&
    pinnedIn('packages/cutout/denoise/').some((rel) => !downloads.has(rel.split('/').pop()))
  )
    errors.push(
      `The build lacks Smart Denoise's model (dist/cutout/<hash>/downloads.json), which packs.json pins. Run ${fetchCommand(['denoise'])} and rebuild.`,
    )
  for (const [group, what] of [
    ['stt', "speech to text's"],
    ['translate', "the offline translation's"],
  ])
    if (
      deploy &&
      pinnedIn(`packages/${group}/files/`).some(
        (rel) => rel.endsWith('.gz') && !downloads.has(gzippedDownload(rel)),
      )
    )
      errors.push(
        `The build lacks ${what} models (dist/cutout/<hash>/downloads.json), which packs.json pins. Run ${fetchCommand([group])} and rebuild.`,
      )
  const larger = 'packages/cutout/larger/'
  if (
    deploy &&
    pinnedIn(larger).some(
      (rel) =>
        !/LICEN[CS]E|NOTICE|\.md$/i.test(rel) && !downloads.has(rel.replace(larger, 'larger/')),
    )
  )
    errors.push(
      `The build lacks the desktop app's larger models (dist/cutout/<hash>/downloads.json), which packs.json pins. Run ${fetchCommand(['larger'])} and rebuild.`,
    )
  const fix = () => `Run ${fetchCommand([...groups].filter(Boolean))} and rebuild.`
  if (differ.length)
    errors.push(
      `${differ.length} built file(s) differ from their pin in packs.json (stale copies of packed files): ${list(differ)}. ${fix()}`,
    )
  if (missing.length)
    errors.push(
      `${missing.length} pinned file(s) of packs.json are missing from the build: ${list(missing)}. ${fix()}`,
    )
  return { errors, checked, hashed }
}

/** packs.json's pins for the checkout that built `dist` (beside it), else `root`'s; none without one */
export function readPins(dist, root) {
  for (const path of [resolve(dist, '..', 'packs.json'), resolve(root, 'packs.json')])
    if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')).files ?? {}
  return {}
}

// The deploy's pack check alone, for the desktop release (docs/spec/desktop.md, What the app
// carries): `node tools/check-web-build/packs.mjs dist`
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
  const dist = resolve(process.argv[2] ?? resolve(root, 'dist'))
  const report = JSON.parse(readFileSync(resolve(dist, 'gladoffice-build.json'), 'utf8'))
  const { errors, checked } = packedCopyErrors({
    dist,
    report,
    pins: readPins(dist, root),
    deploy: true,
  })
  for (const error of errors) console.error(error)
  if (errors.length) process.exitCode = 1
  else console.log(`${checked.toLocaleString('en')} built copies of packed files match packs.json.`)
}
