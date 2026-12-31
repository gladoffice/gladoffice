// SPDX-License-Identifier: Apache-2.0
// Package rules: every part has a content type, every internal relationship points at a
// part that exists (an unreferenced dangling one is dropped), relationship ids are unique.
import { append, attr, children, decode, parse, serialize, setAttr, touch, type El } from './xml'
import {
  CONTENT_TYPES_NAMESPACES,
  escapeAttribute,
  OFFICE_RELATIONSHIPS_NAMESPACES,
  officeRelationshipKind,
  RELATIONSHIPS_NAMESPACES,
  resolveTarget,
} from './opc'
import { SIGNATURE_PART } from './has-signature'
export { resolveTarget }

const O = 'application/vnd.openxmlformats-officedocument.'
const KIND_MAIN = {
  docx: 'wordprocessingml.document.main+xml',
  xlsx: 'spreadsheetml.sheet.main+xml',
  pptx: 'presentationml.presentation.main+xml',
}
const ROOT_RELS = '_rels/.rels'
/** where every Office program writes the main part, and our readers look for it unnamed */
const MAIN_PART = {
  docx: 'word/document.xml',
  xlsx: 'xl/workbook.xml',
  pptx: 'ppt/presentation.xml',
}
const ML = { docx: 'wordprocessingml.', xlsx: 'spreadsheetml.', pptx: 'presentationml.' }
/** the core-properties relationship type, and the spelling early producers wrote */
const CORE_PROPERTIES = new Set([
  'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  'http://schemas.openxmlformats.org/officedocument/2006/relationships/metadata/core-properties',
])
/**
 * Office's relationship type -> content type, for parts that need an Override; another
 * producer's type that ends the same way (`https://vendor.example/…/styles`) gets none.
 */
function typeFor(rel: string, kind: Kind): string | undefined {
  if (CORE_PROPERTIES.has(rel)) return 'application/vnd.openxmlformats-package.core-properties+xml'
  const t = officeRelationshipKind(rel)
  if (t === undefined) return undefined
  if (t === 'officeDocument') return O + KIND_MAIN[kind]
  if (t === 'extended-properties') return O + 'extended-properties+xml'
  if (t === 'theme') return O + 'theme+xml'
  if (t === 'chart') return O + 'drawingml.chart+xml'
  if (t === 'drawing' && kind === 'xlsx') return O + 'drawing+xml'
  const own: Record<Kind, string[]> = {
    docx: 'styles numbering settings fontTable webSettings footnotes endnotes comments header footer'.split(
      ' ',
    ),
    xlsx: 'styles worksheet sharedStrings'.split(' '),
    pptx: 'slide slideLayout slideMaster notesSlide notesMaster presProps viewProps tableStyles'.split(
      ' ',
    ),
  }
  if (!own[kind].includes(t)) return undefined
  const name: Record<string, string> = { sharedStrings: 'sharedStrings', worksheet: 'worksheet' }
  return O + ML[kind] + (name[t] ?? t) + '+xml'
}
const DEFAULTS: Record<string, string> = {
  rels: 'application/vnd.openxmlformats-package.relationships+xml',
  xml: 'application/xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  bmp: 'image/bmp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  emf: 'image/x-emf',
  wmf: 'image/x-wmf',
  wdp: 'image/vnd.ms-photo',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
}

export type Kind = 'docx' | 'xlsx' | 'pptx'

const sourceOf = (relsPart: string) => relsPart.replace(/_rels\/([^/]*)\.rels$/, '$1')

/**
 * `markup` as a child of `parent`, its prefix kept as written: the content-types root's own
 * prefix names the content-types namespace, whatever another part binds it to.
 */
function literal(parent: El, markup: string): El {
  const el = parse(markup)!.root
  el.scope = parent.scope
  el.parent = parent
  return el
}

/**
 * Office opens no package whose own relationships are gone: `main` is named in them again. They
 * may be back without it, as a save that writes the document's properties adds only those.
 */
function nameMainPart(folded: Map<string, string>, text: Map<string, string>, main?: string) {
  const stored = folded.get(ROOT_RELS)
  if (!main || (stored && stored !== ROOT_RELS)) return false
  const empty = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${RELATIONSHIPS_NAMESPACES[0]}"/>`
  const doc = parse(stored ? (text.get(ROOT_RELS) ?? '') : empty)
  if (!doc) return false
  const all = children(doc.root)
  const type = (r: El) => officeRelationshipKind(decode(attr(r, 'Type') ?? ''))
  if (all.some((r) => type(r) === 'officeDocument')) return false
  const used = new Set(all.map((r) => decode(attr(r, 'Id') ?? '')))
  let n = 1
  while (used.has(`rId${n}`)) n++
  const tag = doc.root.name.replace(/Relationships$/, '')
  append(
    doc.root,
    literal(
      doc.root,
      `<${tag}Relationship Id="rId${n}" Type="${OFFICE_RELATIONSHIPS_NAMESPACES[0]}/officeDocument" Target="${escapeAttribute(main)}"/>`,
    ),
  )
  touch(doc.root)
  text.set(ROOT_RELS, doc.head + serialize(doc.root))
  return true
}

/**
 * Fix the package in place: `text` maps XML parts to their (possibly already repaired)
 * text; `names` are all part names. Returns the names of the parts it changed.
 */
export function repairPackageParts(
  kind: Kind,
  names: Set<string>,
  text: Map<string, string>,
): string[] {
  const changed: string[] = []
  // part names compare without letter case (Open Packaging Conventions), as Office opens them
  const folded = new Map([...names].map((name) => [name.toLowerCase(), name]))
  const exists = (part: string) => names.has(part) || folded.has(part.toLowerCase())
  /** the text of `part` under its stored spelling */
  const textOf = (part: string) => text.get(part) ?? text.get(folded.get(part.toLowerCase()) ?? '')
  const types = new Map<string, string>() // lowercase part -> required override
  let hasMain = false
  if (nameMainPart(folded, text, folded.get(MAIN_PART[kind]))) {
    names.add(ROOT_RELS)
    changed.push(ROOT_RELS)
  }
  for (const rels of [...text.keys()].filter((n) => n.endsWith('.rels'))) {
    const source = sourceOf(rels)
    if (source && !exists(source) && rels !== '_rels/.rels') continue
    const doc = parse(text.get(rels)!)
    if (!doc) continue
    const all = children(doc.root).filter((r) => r.name.endsWith('Relationship'))
    // every id decoded with one decoder, on both sides of a reference
    const idOf = (r: El) => decode(attr(r, 'Id') ?? '')
    const used = new Set(all.map(idOf))
    const seen = new Set<string>()
    // the source's references decoded too: r:embed="rId&#49;" names rId1
    const referencedIds = quotedAmong(decode(textOf(source) ?? ''), used)
    let n = 1
    let dirty = false
    for (const r of all) {
      const id = idOf(r)
      // the attribute's XML escapes decoded: `R&amp;D.png` names `R&D.png`
      const target = decode(attr(r, 'Target') ?? '')
      const external = attr(r, 'TargetMode') === 'External'
      // a producer may store the target's percent escapes literally (`notes%20page.xml`)
      const literal = external ? '' : resolveTarget(rels, target.replace(/%/g, '%25'))
      const decoded = external ? '' : resolveTarget(rels, target)
      const part = exists(decoded) || !exists(literal) ? decoded : literal
      const stored = external || exists(part)
      // the source names the id in either quote
      const referenced = referencedIds.has(id)
      if (!stored && !referenced) {
        doc.root.kids.splice(doc.root.kids.indexOf(r), 1)
        dirty = true
        continue
      }
      // a duplicate the source references stays: which of the two it means cannot be
      // known, and a new id would point every reference at the other one
      if (seen.has(id) && !referenced) {
        while (used.has(`rId${n}`)) n++
        used.add(`rId${n}`)
        setAttr(r, 'Id', `rId${n}`)
        dirty = true
      }
      seen.add(idOf(r))
      const type = !external && typeFor(decode(attr(r, 'Type') ?? ''), kind)
      if (rels === '_rels/.rels' && stored && type === O + KIND_MAIN[kind]) hasMain = true
      // keyed by the stored spelling, which the override below is written for
      if (type) types.set((folded.get(part.toLowerCase()) ?? part).toLowerCase(), type)
    }
    if (dirty) {
      touch(doc.root)
      text.set(rels, doc.head + serialize(doc.root))
      changed.push(rels)
    }
  }
  const ctName = '[Content_Types].xml'
  if (!exists(ctName) && hasMain)
    text.set(ctName, `<Types xmlns="${CONTENT_TYPES_NAMESPACES[0]}"/>`)
  const ct = text.has(ctName) ? parse(text.get(ctName)!) : null
  if (!ct) return changed
  const root = ct.root
  const overrides = new Map<string, El>()
  const defaults = new Set<string>()
  let dirty = false
  for (const el of children(root)) {
    if (el.name.endsWith('Override')) {
      // decoded like every name it is compared with: `/word/R&amp;D.xml` names word/R&D.xml
      const part = decode(attr(el, 'PartName') ?? '').replace(/^\//, '')
      const unescaped = decodeURIComponentSafe(part)
      if (!exists(part) && !exists(unescaped)) {
        root.kids.splice(root.kids.indexOf(el), 1)
        dirty = true
      } else {
        overrides.set(part.toLowerCase(), el)
        overrides.set(unescaped.toLowerCase(), el)
      }
    } else if (
      /\.digital-signature-origin$/.test(attr(el, 'ContentType') ?? '') &&
      ![...names].some((name) => SIGNATURE_PART.test(name))
    ) {
      root.kids.splice(root.kids.indexOf(el), 1)
      dirty = true
    } else if (el.name.endsWith('Default'))
      defaults.add(decode(attr(el, 'Extension') ?? '').toLowerCase())
  }
  const tag = root.open.match(/^<([^\s/>]+)/)![1]!.replace(/Types$/, '')
  for (const part of names) {
    if (part === ctName || part.endsWith('/')) continue
    const ext = part.slice(part.lastIndexOf('.') + 1).toLowerCase()
    const need = types.get(part.toLowerCase())
    // every name written back is XML-escaped
    if (need && !overrides.has(part.toLowerCase())) {
      append(
        root,
        literal(
          root,
          `<${tag}Override PartName="${escapeAttribute(`/${part}`)}" ContentType="${escapeAttribute(need)}"/>`,
        ),
      )
      dirty = true
    } else if (!overrides.has(part.toLowerCase()) && !defaults.has(ext)) {
      append(
        root,
        literal(
          root,
          `<${tag}Default Extension="${escapeAttribute(ext)}" ContentType="${escapeAttribute(DEFAULTS[ext] ?? 'application/octet-stream')}"/>`,
        ),
      )
      defaults.add(ext)
      dirty = true
    }
  }
  if (dirty) {
    touch(root)
    text.set(ctName, ct.head + serialize(root))
    changed.push(ctName)
  }
  return changed
}

/**
 * The ids that `text` names in quotes (`"rId1"` or `'rId1'`), read in one pass: an id
 * holds no quote, so a quoted id is exactly the run between two neighbouring quotes.
 */
function quotedAmong(text: string, ids: ReadonlySet<string>): Set<string> {
  const found = new Set<string>()
  for (const quote of ['"', "'"]) {
    for (let at = text.indexOf(quote); at >= 0;) {
      const next = text.indexOf(quote, at + 1)
      if (next < 0) break
      const run = text.slice(at + 1, next)
      if (ids.has(run)) found.add(run)
      at = next
    }
  }
  return found
}

function decodeURIComponentSafe(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}
