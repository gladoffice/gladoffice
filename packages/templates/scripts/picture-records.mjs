// SPDX-License-Identifier: MIT
/**
 * The picture library's records (IMAGES.md, Picture library records; docs/spec/stylepick.md,
 * Picture library): what the templates say about each picture, the record format of
 * `assets/library.json`, its check, and the browser index built from it. Pure, no Node
 * APIs: the builder (`build-library.mjs`), the validator and the tests share it.
 */
import { TEXT_SIDES, subjectSentence } from './picture-measure.mjs'

/** `assets/library.json`'s format. */
export const LIBRARY_VERSION = 1

/** Why a picture is not in the library (`reason`). */
export const LIBRARY_REASONS = Object.freeze(['role', 'decoration', 'kind', 'listed', 'unused'])

/** Manifest kinds that are never library pictures: they are made for one design. */
export const NON_LIBRARY_KINDS = Object.freeze(['texture', 'pattern', 'graphic'])

/** Roles of pictures that are never library pictures. */
export const NON_LIBRARY_ROLES = Object.freeze(['logo', 'icon', 'qr', 'chart', 'video'])

/** The browser index's format (`library/index.json`). */
export const INDEX_VERSION = 1

/** Bits of a browser index row's flags. */
export const INDEX_FLAGS = Object.freeze({ cropSquareTight: 1, cutout: 2, thumb: 4 })

/** The shard of pictures without a catalogue style. */
export const OTHER_SHARD = 'other'

const HEX = /^#[0-9A-F]{6}$/

/**
 * How the templates use each `asset:` picture: its roles (`''` for none), decoration
 * kinds, the templates' `styles` (the picker's styles only: a template's `looks` never
 * reach the library; template-semantics.md, Styles and looks) and the number of templates.
 * @param {Iterable<{ id: string, styles?: string[], pages: { elements: any[] }[] }>} templates
 * @returns {Map<string, { roles: Set<string>, decos: Set<string>, styles: Set<string>, templates: Set<string> }>}
 */
export function pictureUses(templates) {
  const uses = new Map()
  const visit = (elements, template) => {
    for (const el of elements ?? []) {
      if (el.type === 'image' && typeof el.src === 'string' && el.src.startsWith('asset:')) {
        const name = el.src.slice('asset:'.length)
        let use = uses.get(name)
        if (!use)
          uses.set(
            name,
            (use = { roles: new Set(), decos: new Set(), styles: new Set(), templates: new Set() }),
          )
        use.roles.add(el.role ?? '')
        if (el.deco) use.decos.add(el.deco)
        for (const style of template.styles ?? []) use.styles.add(style)
        use.templates.add(template.id)
      }
      if (el.type === 'group') visit(el.children, template)
    }
  }
  for (const template of templates)
    for (const page of template.pages ?? []) visit(page.elements, template)
  return uses
}

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * The fields of a picture's record that come from the manifest and the templates, not
 * from its pixels: `styles`, `subjectSentence`, `subject`, `flags`, `thumb`, and
 * `library: false` with a `reason` for a picture the library leaves out.
 * @param {string} name
 * @param {Record<string, any>} asset its manifest record
 * @param {ReturnType<typeof pictureUses> extends Map<string, infer U> ? U | undefined : never} use
 * @param {{ listed?: Record<string, string>, subjects?: Record<string, string>, subjectOf?: (sentence: string | undefined, name: string) => string | undefined }} [sources]
 */
export function derivedFields(name, asset, use, sources = {}) {
  const own = asset.origin === 'stylepick'
  const styles = own ? [...(asset.styles ?? [])] : [...(use?.styles ?? [])].sort(byCodePoint)
  const sentence = subjectSentence(asset.prompt)
  // the subject the picture is labelled with (stylepick's data/picture-subjects.json), else
  // one its sentence or description names (keywords), else a style picture's own
  const subject =
    sources.subjects?.[name] ??
    sources.subjectOf?.(sentence ?? asset.description, name) ??
    (own ? asset.subject : undefined)
  const out = { styles }
  if (sentence) out.subjectSentence = sentence
  if (subject) out.subject = subject
  if (asset.flags?.length) out.flags = [...asset.flags]
  if (asset.thumb) out.thumb = true
  const reason = !own ? exclusion(name, asset, use, sources.listed) : undefined
  if (reason) {
    out.library = false
    out.reason = reason
  }
  return out
}

/** why a template picture is not in the library, or undefined */
function exclusion(name, asset, use, listed) {
  if (listed?.[name]) return 'listed'
  if (NON_LIBRARY_KINDS.includes(asset.kind)) return 'kind'
  if (!use) return 'unused'
  if ([...use.roles].some((role) => NON_LIBRARY_ROLES.includes(role))) return 'role'
  if (use.decos.size) return 'decoration'
  if (!use.roles.has('picture')) return 'role'
  return undefined
}

/**
 * One record of `assets/library.json`: the picture's hash and bytes, what was measured
 * (`aspect`, `palette`, `textSide`, `cutout`) and the derived fields, keys in a fixed order.
 */
export function libraryRecord({ sha256, bytes, width, height }, measured, derived) {
  const record = {
    sha256,
    bytes,
    aspect: Math.round((width / height) * 1000) / 1000,
    palette: measured.palette,
    textSide: measured.textSide,
  }
  if (measured.cutout) record.cutout = true
  return { ...record, ...derived }
}

/** The measured part of a record, to carry over when the picture has not changed. */
export const measuredOf = (record) => ({
  palette: record.palette,
  textSide: record.textSide,
  cutout: !!record.cutout,
})

/**
 * `assets/library.json` as text: one record per line, pictures in code-point order, so
 * a delivery adds lines and a changed picture changes one.
 * @param {{ measure: number, pictures: Record<string, object> }} library
 */
export function serializeLibrary({ measure, pictures }) {
  const names = Object.keys(pictures).sort(byCodePoint)
  const lines = names.map(
    (name, i) =>
      `    ${JSON.stringify(name)}: ${JSON.stringify(pictures[name])}${i < names.length - 1 ? ',' : ''}`,
  )
  return `{\n  "version": ${LIBRARY_VERSION},\n  "measure": ${measure},\n  "pictures": {\n${lines.join('\n')}\n  }\n}\n`
}

/**
 * `assets/library-exclude.json` as text: one picture per line, in code-point order.
 * @param {Record<string, string>} listed name → why
 */
export function serializeExclusions(listed) {
  const names = Object.keys(listed).sort(byCodePoint)
  return `{\n${names.map((n) => `  ${JSON.stringify(n)}: ${JSON.stringify(listed[n])}`).join(',\n')}\n}\n`
}

/** Whether a picture is in the library. */
export const inLibrary = (record) => record.library !== false

/**
 * Whether a template picture (`asset:<name>`) is a cut-out by the library's flags: the 2.5D
 * photo's depths come from it (docs/spec/motion.md, 9.7; artboard `cutoutDepths`).
 * @param {{ pictures: Record<string, { cutout?: boolean }> }} library
 */
export const libraryCutout = (library) => (src) =>
  typeof src === 'string' &&
  src.startsWith('asset:') &&
  library.pictures[src.slice('asset:'.length)]?.cutout === true

/**
 * Problems of `assets/library.json` against the manifest and the templates: a picture
 * without a record, a record without a picture, a record whose picture changed (bytes or
 * size) or whose derived fields are out of date, and malformed measurements.
 * @param {Record<string, any>} manifest the manifest's `assets`
 * @param {{ version: number, measure: number, pictures: Record<string, any> }} library
 * @param {ReturnType<typeof pictureUses>} uses
 * @param {{ measure: number, listed?: Record<string, string>, subjects?: Record<string, string>, subjectOf?: (sentence: string | undefined, name: string) => string | undefined }} options
 */
export function checkLibrary(manifest, library, uses, options) {
  const errors = []
  const run = 'run node scripts/build-library.mjs'
  if (library.version !== LIBRARY_VERSION)
    return [`assets/library.json: version must be ${LIBRARY_VERSION}`]
  if (library.measure !== options.measure)
    return [
      `assets/library.json: measured with method ${library.measure}, now ${options.measure}: ${run}`,
    ]
  const pictures = library.pictures ?? {}
  for (const name of Object.keys(manifest))
    if (!pictures[name]) errors.push(`picture "${name}" has no library record: ${run}`)
  for (const [name, record] of Object.entries(pictures)) {
    const asset = manifest[name]
    const at = (message) => errors.push(`library record "${name}": ${message}`)
    if (!asset) {
      at(`no such picture in assets/manifest.json: ${run}`)
      continue
    }
    if (record.bytes !== asset.bytes) at(`the picture changed (bytes): ${run}`)
    if (!/^[0-9a-f]{64}$/.test(record.sha256 ?? '')) at('sha256 required')
    const aspect = Math.round((asset.width / asset.height) * 1000) / 1000
    if (record.aspect !== aspect) at(`aspect ${record.aspect} ≠ ${aspect} from its size: ${run}`)
    if (!Array.isArray(record.palette) || !record.palette.every((c) => HEX.test(c)))
      at('palette must be a list of #RRGGBB colours')
    if (!TEXT_SIDES.includes(record.textSide)) at(`textSide must be one of ${TEXT_SIDES.join('|')}`)
    if (record.cutout !== undefined && record.cutout !== true) at('cutout is true or absent')
    if (record.reason !== undefined && !LIBRARY_REASONS.includes(record.reason))
      at(`reason must be one of ${LIBRARY_REASONS.join('|')}`)
    const derived = derivedFields(name, asset, uses.get(name), options)
    for (const key of [
      'styles',
      'subjectSentence',
      'subject',
      'flags',
      'thumb',
      'library',
      'reason',
    ])
      if (JSON.stringify(record[key]) !== JSON.stringify(derived[key]))
        at(`${key} is out of date with the templates and the manifest: ${run}`)
  }
  return errors
}

/**
 * The browser picture index (IMAGES.md, Picture library records › Browser index): only
 * pictures in the library, sharded by style group. `index.json` lists the catalogue
 * styles in order with the shard of each, the shards and the subjects; each shard is a
 * list of rows `[name, styles, aspect × 100, textSide, flags, subject]` (styles as
 * positions in the index's list, textSide as a position in `TEXT_SIDES`, flags as
 * `INDEX_FLAGS` bits, subject as a position in the subjects or -1). A picture is in the
 * shard of each group its styles are in; one without a catalogue style is in `other`.
 * `similar` lists, for each subject, the positions of its similar subjects
 * (`similarSubjects`; none without it).
 * @param {Record<string, any>} pictures `assets/library.json`'s pictures
 * @param {{ id: string, group: string }[]} styles the catalogue styles (`styles/styles.json`, byeskills ones)
 * @param {(subject: string) => string[]} [similarSubjects]
 * @returns {Record<string, unknown>} file name → content
 */
export function libraryIndex(pictures, styles, similarSubjects) {
  const ids = styles.map((s) => s.id)
  const position = new Map(ids.map((id, i) => [id, i]))
  const shards = [...new Set(styles.map((s) => s.group))].sort(byCodePoint)
  shards.push(OTHER_SHARD)
  const shardOf = new Map(styles.map((s) => [s.id, shards.indexOf(s.group)]))
  const subjects = [
    ...new Set(
      Object.values(pictures).flatMap((r) => (r.subject && inLibrary(r) ? [r.subject] : [])),
    ),
  ].sort(byCodePoint)
  const rows = shards.map(() => [])
  for (const name of Object.keys(pictures).sort(byCodePoint)) {
    const record = pictures[name]
    if (!inLibrary(record)) continue
    const own = record.styles.filter((id) => position.has(id))
    const flags =
      (record.flags?.includes('crop-square-tight') ? INDEX_FLAGS.cropSquareTight : 0) |
      (record.cutout ? INDEX_FLAGS.cutout : 0) |
      (record.thumb ? INDEX_FLAGS.thumb : 0)
    const row = [
      name,
      own.map((id) => position.get(id)),
      Math.round(record.aspect * 100),
      TEXT_SIDES.indexOf(record.textSide),
      flags,
      record.subject ? subjects.indexOf(record.subject) : -1,
    ]
    const homes = own.length ? [...new Set(own.map((id) => shardOf.get(id)))] : [shards.length - 1]
    for (const shard of homes) rows[shard].push(row)
  }
  const files = {
    'index.json': {
      version: INDEX_VERSION,
      sides: TEXT_SIDES,
      styles: ids,
      shard: ids.map((id) => shardOf.get(id)),
      shards,
      subjects,
      similar: subjects.map((subject) =>
        (similarSubjects?.(subject) ?? [])
          .map((id) => subjects.indexOf(id))
          .filter((at) => at >= 0),
      ),
    },
  }
  shards.forEach((shard, i) => (files[`${shard}.json`] = rows[i]))
  return files
}
