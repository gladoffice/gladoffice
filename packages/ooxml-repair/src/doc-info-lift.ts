// SPDX-License-Identifier: Apache-2.0
// Info in the git-friendly packages (docs/format/gladdoc.md and gladsheet.md, Info): the
// common metadata of `docProps/core.xml` lifted out of the stored part into the envelope's
// `info` block, written back into it on decoding, and the Info a stored package holds. Works
// on `@gladoffice/gladformat`'s XML elements, which both codecs keep their parts in.
import { el, kidsEl, textOf, tx, type XEl } from '@gladoffice/gladformat'
import {
  cleanMetadata,
  keepRicherMetadata,
  readMetadata,
  type Metadata,
} from '@gladoffice/gladformat/metadata'
import {
  DOC_INFO_PLACES,
  OFFICE_FIELDS,
  fromOfficeValues,
  toOfficeValues,
  type DocInfo,
  type DocInfoPlace,
  type OfficeField,
  type OfficeValues,
} from './doc-info'
import { cleanDocInfo } from './doc-info-fields'

/** core.xml's elements that are common metadata, in the order they are written back */
export const LIFTED_FIELDS = [
  'title',
  'creator',
  'keywords',
  'description',
  'language',
] as const satisfies readonly OfficeField[]

/** the namespace `prefix` stands for on `e` or on the part's root */
const nsOf = (prefix: string, e: XEl, root: XEl): string | undefined => {
  const key = prefix ? `xmlns:${prefix}` : 'xmlns'
  return (e.attrs.find(([k]) => k === key) ?? root.attrs.find(([k]) => k === key))?.[1]
}

/** The children of a properties part's `root` that hold `place`'s field. */
function fieldEls(root: XEl, place: DocInfoPlace): XEl[] {
  return kidsEl(root).filter((e) => {
    const i = e.name.indexOf(':')
    return (
      e.name.slice(i + 1) === place.name &&
      nsOf(i < 0 ? '' : e.name.slice(0, i), e, root) === place.ns
    )
  })
}

/** the field of the metadata each lifted element holds */
const META_FIELD = {
  title: 'title',
  creator: 'authors',
  keywords: 'keywords',
  description: 'description',
  language: 'language',
} as const satisfies Record<(typeof LIFTED_FIELDS)[number], keyof Metadata>

/** Whether a value passes the strict reader (`readMetadata` reports nothing). */
function valid(meta: Metadata): boolean {
  let ok = true
  readMetadata(meta, () => (ok = false))
  return ok
}

/**
 * The `info` a save writes, taken out of `core`, the root of `docProps/core.xml`: its common
 * metadata with the richer values of `rich` (the Info given, else the previous version's) where
 * Office's say the same (`keepRicherMetadata`). An element is removed from the part and its
 * field kept in `info` when it is the field's only one, has no attributes and no child
 * elements, is not empty, and `info` gives back exactly its text; any other element stays, and
 * its field is not in `info`. Without a part, `info` is what `rich` has that Office cannot hold.
 * `given`: `rich` is the Info as the editor or a setDocumentInfo set it, so the fields it
 * changes are written as they are, with no trip through Office's strings, and the part's
 * elements of those fields go (the reader writes them back); a field it gives with the string
 * the part already holds is not a change and is lifted as above, like a field it does not
 * give. A changed field that is not valid common metadata is refused (thrown).
 */
export function liftCoreInfo(core: XEl | undefined, rich?: Metadata, given = false): Metadata {
  const found = new Map<(typeof LIFTED_FIELDS)[number], { el: XEl; value: string }>()
  for (const field of core ? LIFTED_FIELDS : []) {
    const els = fieldEls(core!, DOC_INFO_PLACES[field])
    const e = els[0]
    if (els.length !== 1 || !e || e.attrs.length || e.kids.some((k) => k.t === 'el')) continue
    const value = textOf(e)
    if (value) found.set(field, { el: e, value })
  }
  const flat = fromOfficeValues(Object.fromEntries([...found].map(([f, v]) => [f, v.value])))
  const set = given && rich ? changedFields(core, rich) : {}
  const info: Metadata = cleanMetadata(rich ? { ...keepRicherMetadata(flat, rich), ...set } : flat)
  const back = toOfficeValues(info)
  for (const field of LIFTED_FIELDS) {
    const at = found.get(field)
    const key = META_FIELD[field]
    if (set[key] !== undefined) {
      const gone = new Set<unknown>(core ? fieldEls(core, DOC_INFO_PLACES[field]) : [])
      if (core) core.kids = core.kids.filter((k) => !gone.has(k))
    } else if (at && back[field] === at.value && valid({ [key]: info[key] })) {
      core!.kids = core!.kids.filter((k) => k !== at.el)
    } else delete info[key]
  }
  return info
}

/**
 * The fields of a given Info that change what `core` holds: a field whose Office string the
 * part already holds, or that reads the same from it, is inherited, not set. Throws when a
 * changed field is malformed.
 */
function changedFields(core: XEl | undefined, rich: Metadata): Metadata {
  const held = core ? officeValues(core, undefined) : {}
  const read = fromOfficeValues(held) as Record<string, unknown>
  const office = toOfficeValues(rich)
  const set: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(cleanMetadata(rich))) {
    const field = LIFTED_FIELDS.find((f) => META_FIELD[f] === key)
    // the same string, or the same once split ("a,b" holds the keywords "a; b" gives)
    if (
      field &&
      ((held[field] ?? '') === (office[field] ?? '') ||
        JSON.stringify(read[key]) === JSON.stringify(value))
    )
      continue
    set[key] = value
  }
  const bad: string[] = []
  readMetadata(set, (path) => bad.push(path))
  if (bad.length)
    throw new Error(
      `Info: ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} not valid (docs/format/README.md, Common metadata)`,
    )
  return set as Metadata
}

/**
 * Write `info`'s common metadata into `core` as Office holds it (docs/format/README.md, In
 * other formats): before the part's other elements, in `LIFTED_FIELDS` order, replacing any
 * element of a field `info` has, with the prefix the part declares for the namespace.
 */
export function putCoreInfo(core: XEl, info: Metadata): void {
  const values = toOfficeValues(info)
  const added: XEl[] = []
  for (const field of LIFTED_FIELDS) {
    const value = values[field]
    if (!value) continue
    const place = DOC_INFO_PLACES[field]
    const old = new Set(fieldEls(core, place))
    core.kids = core.kids.filter((k) => !(k.t === 'el' && old.has(k)))
    const declared = core.attrs.find(([k, v]) => v === place.ns && k.startsWith('xmlns'))?.[0]
    let name: string
    if (declared === 'xmlns') name = place.name
    else if (declared) name = `${declared.slice(6)}:${place.name}`
    else {
      // the usual prefix, else the first free one when the part binds it to another namespace
      const bound = (p: string) => core.attrs.some(([k]) => k === `xmlns:${p}`)
      let prefix = place.prefix
      for (let n = 1; bound(prefix); n++) prefix = `${place.prefix}${n}`
      core.attrs.push([`xmlns:${prefix}`, place.ns])
      name = `${prefix}:${place.name}`
    }
    added.push(el(name, [], [tx(value)]))
  }
  core.kids.unshift(...added)
}

/**
 * The root of `docProps/core.xml` with `info` written into it, for a package that has no such
 * part; undefined when `info` holds nothing Office keeps there.
 */
export function newCoreWith(info: Metadata): XEl | undefined {
  const core = el('cp:coreProperties', [
    ['xmlns:cp', DOC_INFO_PLACES.keywords.ns],
    ['xmlns:dc', DOC_INFO_PLACES.title.ns],
    ['xmlns:dcterms', 'http://purl.org/dc/terms/'],
    ['xmlns:dcmitype', 'http://purl.org/dc/dcmitype/'],
    ['xmlns:xsi', 'http://www.w3.org/2001/XMLSchema-instance'],
  ])
  putCoreInfo(core, info)
  return core.kids.length ? core : undefined
}

/** The Office values of the properties parts' roots (one string each, as `readOfficeValues`). */
function officeValues(core: XEl | undefined, app: XEl | undefined): OfficeValues {
  const values: OfficeValues = {}
  for (const field of OFFICE_FIELDS) {
    const place = DOC_INFO_PLACES[field]
    const root = place.part === 'core' ? core : app
    const value = root ? textOf(fieldEls(root, place)[0] ?? el('x')) : ''
    if (value) values[field] = value
  }
  return values
}

/**
 * The Info of a stored package (docs/spec/document-info.md): the `info` block over the values
 * its `core.xml` still holds (an older file's, or one that did not read back exactly), and
 * Office's subject, category and company.
 */
export function storedDocInfo(
  info: Metadata | undefined,
  core: XEl | undefined,
  app: XEl | undefined,
): DocInfo {
  return cleanDocInfo({
    ...fromOfficeValues(officeValues(core, app)),
    ...cleanMetadata(info ?? {}),
  })
}
