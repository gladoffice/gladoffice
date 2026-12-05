// SPDX-License-Identifier: Apache-2.0
/**
 * Dot's template deliveries of packages T1 and T2 (packages/templates/IMPORT.md, Package T):
 * reading a delivery zip, checking it against its SHA256SUMS and its summary, and the
 * rules every delivered template must meet before the repository's gates run. The work
 * folder holds the checked files until the importer moves them into the batch folder.
 */
import { createHash } from 'node:crypto'
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  hashDeliveryFile,
  joinDeliveryParts,
  readDeliveryZip,
} from '../../../packages/templates/tools/lib/unpack-delivery.mjs'
import {
  assetName,
  forEachPictureSource,
} from '../../../packages/templates/scripts/picture-sources.mjs'

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The series of the packages: T1 new templates (`-t001`…), T2 redos of `-oNNN` templates. */
const SERIES = {
  T1: { suffix: /-t\d{3}$/, placeholder: /^t\d{3}-[a-z0-9]+(-[a-z0-9]+)*\.png$/, redo: false },
  T2: { suffix: /-o\d{3}$/, placeholder: /^o\d{3}-redo-[a-z0-9]+(-[a-z0-9]+)*\.png$/, redo: true },
}
const AUTHOR = 'GPT 6.2 Astra xhigh'
/** a delivery's label: `T1-B01`, a correction `T1-B01-r2` */
const LABEL = /^(T[12])-B\d{2}(-r\d+)?$/

/** Every path a delivery may hold; anything else refuses it. */
const ALLOWED = [
  /^files\/templates\/[a-z0-9-]+\.json$/,
  /^files\/slots\/[a-z0-9-]+\.json$/,
  /^files\/assets\/img\/[a-z0-9-]+\.png$/,
  /^notes\/checks\/[a-z0-9-]+\.json$/,
  /^notes\/[A-Za-z0-9._-]+\.md$/,
  /^(REPORT\.md|SHA256SUMS|summary\.json|assets-manifest-additions\.json|picture-slots\.json|pending-meta-ids\.txt)$/,
]

/**
 * Join a split delivery on disk and verify its outer `<label>-SHA256.txt` when present.
 * Write the allowed files into a fresh work folder, returning their paths, sizes and hashes.
 */
export async function readZip(path, work) {
  const problems = []
  let name = basename(path)
  const part = /^(.*\.zip)\.part\d{3}$/.exec(name)
  const dir = dirname(path)
  let parts = []
  if (part) {
    name = part[1]
    parts = readdirSync(dir)
      .filter((f) => f.startsWith(`${name}.part`) && /\.part\d{3}$/.test(f))
      .sort()
  }
  const label = /gladoffice-templates-(T[12]-B\d{2}(?:-r\d+)?)-/.exec(name)?.[1]
  const sums = label && join(dir, `${label}-SHA256.txt`)
  if (sums && existsSync(sums)) {
    for (const line of readFileSync(sums, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const [hash, file, size] = line.trim().split(/\s+/)
      const at = join(dir, file)
      if (!existsSync(at)) {
        problems.push(`${file} (named in ${basename(sums)}) is missing`)
        continue
      }
      if ((await hashDeliveryFile(at)) !== hash)
        problems.push(`${file}: SHA-256 differs from ${basename(sums)}`)
      if (size && Number(size) !== statSync(at).size)
        problems.push(`${file}: size differs from ${basename(sums)}`)
    }
  }
  const select = (path) => {
    if (path.endsWith('/')) return false
    if (path.includes('..') || path.startsWith('/') || !ALLOWED.some((re) => re.test(path))) {
      problems.push(`unexpected file in the delivery: ${path}`)
      return false
    }
    return true
  }
  mkdirSync(work, { recursive: true })
  const temp = mkdtempSync(join(work, 'delivery-'))
  const unpacked = join(temp, 'unpacked')
  mkdirSync(unpacked)
  const files = Object.create(null)
  const consume = (name, read) => {
    const path = join(unpacked, name)
    mkdirSync(dirname(path), { recursive: true })
    const hash = createHash('sha256')
    let size = 0
    const fd = openSync(path, 'w')
    try {
      read((chunk) => {
        writeFileSync(fd, chunk)
        hash.update(chunk)
        size += chunk.length
      })
    } finally {
      closeSync(fd)
    }
    files[name] = { path, size, hash: hash.digest('hex') }
  }
  try {
    let source = path
    if (part) {
      source = join(temp, name)
      await joinDeliveryParts(
        parts.map((part) => join(dir, part)),
        source,
      )
    }
    await readDeliveryZip(source, !!part, select, consume)
    if (part) rmSync(source)
    return { files, temp, unpacked, name, problems }
  } catch (error) {
    rmSync(temp, { recursive: true, force: true })
    throw error
  }
}

const text = (file) => readFileSync(file.path, 'utf8')
const json = (files, path, problems) => {
  if (!files[path]) {
    problems.push(`${path} is missing`)
    return undefined
  }
  try {
    return JSON.parse(text(files[path]))
  } catch (e) {
    problems.push(`${path}: invalid JSON (${/** @type {Error} */ (e).message})`)
    return undefined
  }
}

/**
 * Checks a delivery's files against its SHA256SUMS and its summary.json and reads it.
 * Every file under `files/` and `notes/checks/` must be listed with its SHA-256, and
 * the summary's hashes, templates and the pending ids must agree. Returns the delivery
 * (label, series, templates with their slots and checks) and the problems; any problem
 * refuses the whole delivery.
 */
export function readDelivery(files) {
  const problems = []
  const sums = new Map()
  if (!files.SHA256SUMS) problems.push('SHA256SUMS is missing')
  else
    for (const line of text(files.SHA256SUMS).split(/\r?\n/).filter(Boolean)) {
      const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line.trim())
      if (!m) problems.push(`SHA256SUMS: bad line "${line}"`)
      else sums.set(m[2], m[1])
    }
  for (const [path, hash] of sums) {
    if (!files[path]) problems.push(`${path} is listed in SHA256SUMS but not in the zip`)
    else if (files[path].hash !== hash) problems.push(`${path}: SHA-256 differs from SHA256SUMS`)
  }
  for (const path of Object.keys(files))
    if ((path.startsWith('files/') || path.startsWith('notes/checks/')) && !sums.has(path))
      problems.push(`${path} is not listed in SHA256SUMS`)
  const summary = json(files, 'summary.json', problems) ?? {}
  for (const [path, hash] of Object.entries(summary.hashes ?? {}))
    if (sums.get(path) !== hash)
      problems.push(`summary.json: the hash of ${path} differs from SHA256SUMS`)
  const label = String(summary.delivery ?? '')
  const m = LABEL.exec(label)
  if (!m) problems.push(`summary.json: delivery "${label}" is not a T1 or T2 batch label`)
  const series = m?.[1] ?? String(summary.series ?? '')
  if (m && summary.series !== undefined && summary.series !== series)
    problems.push(`summary.json: series "${summary.series}" does not match the label ${label}`)
  const rule = SERIES[series]
  const ids = Object.keys(files)
    .map((p) => /^files\/templates\/(.+)\.json$/.exec(p)?.[1])
    .filter(Boolean)
    .sort()
  const listed = [...(summary.templates ?? [])].sort()
  if (ids.join() !== listed.join())
    problems.push(
      `summary.json templates (${listed.join(', ')}) differ from the files (${ids.join(', ')})`,
    )
  const pending = files['pending-meta-ids.txt']
    ? text(files['pending-meta-ids.txt']).split(/\s+/).filter(Boolean).sort()
    : []
  const additions = json(files, 'assets-manifest-additions.json', problems) ?? {}
  const templates = []
  for (const id of ids) {
    const t = json(files, `files/templates/${id}.json`, problems)
    if (!t) continue
    const slots = files[`files/slots/${id}.json`]
      ? json(files, `files/slots/${id}.json`, problems)
      : null
    const check = files[`notes/checks/${id}.json`]
      ? json(files, `notes/checks/${id}.json`, problems)
      : null
    templates.push({
      id,
      template: t,
      slots: slots?.slots ?? [],
      check,
      own: rule ? ownProblems(t, id, { rule, slots, pending, files, additions }) : [],
    })
  }
  return {
    label: m ? label : '',
    series,
    batch: label.replace(/-r\d+$/, ''),
    redo: !!rule?.redo,
    summary,
    additions,
    pending,
    templates,
    report: files['REPORT.md'] ? text(files['REPORT.md']) : '',
    problems,
  }
}

/**
 * The package rules a delivered template must meet on top of the repository's validator
 * (TASK.md of the packages, sections 2, 5.2 and 6): its id, author, English-first
 * metadata, and one slot record and one placeholder file for each picture frame.
 */
function ownProblems(t, id, { rule, slots, pending, files, additions }) {
  const out = []
  if (t.id !== id) out.push(`"id" ${t.id} differs from the file name`)
  if (!rule.suffix.test(id))
    out.push(`id ${id} does not end in the series' suffix (${rule.suffix.source})`)
  if (t.author !== AUTHOR) out.push(`author "${t.author}" is not "${AUTHOR}"`)
  if (t.created !== undefined) out.push('"created" is set (the import sets it)')
  if (t.colorScheme !== undefined) out.push('"colorScheme" is set (store-schemes writes it)')
  const strings = (v) =>
    typeof v === 'string'
      ? [v]
      : v && typeof v === 'object'
        ? Object.values(v).flatMap(strings)
        : []
  const placeholder = strings(t.i18n).some((s) => s.startsWith('EN: '))
  if (!placeholder) out.push('i18n has no "EN: " placeholder: T templates ship English first')
  if (!pending.includes(id)) out.push('not listed in pending-meta-ids.txt')
  const frames = pictureFrames(t)
  const records = new Map((slots?.slots ?? []).map((s) => [s.asset, s]))
  if (frames.length && slots?.template !== id)
    out.push(`files/slots/${id}.json is missing or names another template`)
  for (const f of frames) {
    if (!f.asset) {
      out.push(`page ${f.page} ${f.element}: a picture source that is no asset:<placeholder>`)
      continue
    }
    if (!rule.placeholder.test(f.asset))
      out.push(`page ${f.page} ${f.element}: "${f.asset}" is not a placeholder name of the series`)
    if (!records.has(f.asset))
      out.push(`page ${f.page} ${f.element}: no slot record for ${f.asset}`)
    if (!files[`files/assets/img/${f.asset}`]) out.push(`${f.asset}: placeholder file missing`)
    if (!additions[f.asset]) out.push(`${f.asset}: no record in assets-manifest-additions.json`)
  }
  const used = new Set(frames.map((f) => f.asset))
  for (const s of slots?.slots ?? []) {
    if (!used.has(s.asset)) out.push(`slot ${s.asset} has no picture frame in the template`)
    if (s.fill !== 'library' && s.fill !== 'generate') out.push(`slot ${s.asset}: fill "${s.fill}"`)
    if (typeof s.query !== 'string' || s.query.trim().split(/\s+/).length < 2)
      out.push(`slot ${s.asset}: no library query`)
    if (s.fill === 'generate' && !/Subject:\s*\S/.test(String(s.brief ?? '')))
      out.push(`slot ${s.asset}: a generate slot without a brief with "Subject:"`)
  }
  return out
}

/**
 * Every picture frame of a template: `{ page (1-based), element, field, holder, el, asset }`,
 * in the order of forEachPictureSource; `asset` is the file of an `asset:` source, else
 * undefined. A procedural texture fill (paper, cloth) is no frame.
 */
export function pictureFrames(t) {
  const out = []
  forEachPictureSource(t, ({ field, holder, page, element }) => {
    if (holder.texture && typeof holder.texture === 'object') return
    out.push({
      page: page + 1,
      element: field === 'background' ? 'page-background' : (element?.id ?? ''),
      field,
      holder,
      el: element,
      asset: assetName(holder.src),
    })
  })
  return out
}
