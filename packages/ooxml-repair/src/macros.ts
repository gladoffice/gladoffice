// SPDX-License-Identifier: Apache-2.0
// Macros out of a package (docs/spec/gladsheet.md, Macros): an .xlsx, .docx or .pptx never
// holds a VBA project. Docs, Sheets and the CLI drop it with this one helper when a
// macro-enabled document is saved in a format without macros.
import { assertZipInflatesWithinLimits } from '@gladoffice/zip-gate'
import { mainPart } from './main-part'
import { addOverride, resolveTarget } from './opc'
import { attr, children, localName, parse, serialize, setAttr, touch, type El } from './xml'
import { entryTimes } from './zip'

const VBA_PROJECT = 'http://schemas.microsoft.com/office/2006/relationships/vbaProject'
const VBA_CONTENT = 'application/vnd.ms-office.vbaProject'
const OOXML = 'application/vnd.openxmlformats-officedocument.'

/** each macro-enabled main content type and the plain one of its family */
const PLAIN = {
  'application/vnd.ms-excel.sheet.macroEnabled.main+xml': `${OOXML}spreadsheetml.sheet.main+xml`,
  'application/vnd.ms-excel.template.macroEnabled.main+xml': `${OOXML}spreadsheetml.template.main+xml`,
  'application/vnd.ms-word.document.macroEnabled.main+xml': `${OOXML}wordprocessingml.document.main+xml`,
  'application/vnd.ms-word.template.macroEnabledTemplate.main+xml': `${OOXML}wordprocessingml.template.main+xml`,
  'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml': `${OOXML}presentationml.presentation.main+xml`,
  'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml': `${OOXML}presentationml.slideshow.main+xml`,
  'application/vnd.ms-powerpoint.template.macroEnabled.main+xml': `${OOXML}presentationml.template.main+xml`,
}

/** each plain template's main content type and the document's it makes */
const PLAIN_TEMPLATES = {
  [`${OOXML}wordprocessingml.template.main+xml`]: `${OOXML}wordprocessingml.document.main+xml`,
  [`${OOXML}spreadsheetml.template.main+xml`]: `${OOXML}spreadsheetml.sheet.main+xml`,
  [`${OOXML}presentationml.template.main+xml`]: `${OOXML}presentationml.presentation.main+xml`,
}

/** every template's (and a macro show's) main content type and the document's it makes, macros kept */
const TEMPLATE_DOCUMENT = {
  ...PLAIN_TEMPLATES,
  'application/vnd.ms-word.template.macroEnabledTemplate.main+xml':
    'application/vnd.ms-word.document.macroEnabled.main+xml',
  'application/vnd.ms-excel.template.macroEnabled.main+xml':
    'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
  'application/vnd.ms-powerpoint.template.macroEnabled.main+xml':
    'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
  'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml':
    'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
}

/** `PLAIN`, with every template mapped to the document, workbook or deck it makes */
const AS_DOCUMENT = {
  ...PLAIN,
  ...PLAIN_TEMPLATES,
  'application/vnd.ms-word.template.macroEnabledTemplate.main+xml':
    PLAIN['application/vnd.ms-word.document.macroEnabled.main+xml'],
  'application/vnd.ms-excel.template.macroEnabled.main+xml':
    PLAIN['application/vnd.ms-excel.sheet.macroEnabled.main+xml'],
  // a show converts as the deck it shows (conversions.md, 11)
  [`${OOXML}presentationml.slideshow.main+xml`]: `${OOXML}presentationml.presentation.main+xml`,
  'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml':
    PLAIN['application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'],
  'application/vnd.ms-powerpoint.template.macroEnabled.main+xml':
    PLAIN['application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml'],
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** remove `el` from its parent */
function cut(el: El): void {
  const parent = el.parent!
  parent.kids.splice(parent.kids.indexOf(el), 1)
  touch(parent)
}

/**
 * The package without its VBA project: the project, the parts only it refers to (its
 * signature, its data) and their relationships and content types go, and the main part
 * takes its family's plain content type (also when the package had no project). A package
 * without macros comes back as the same bytes. With `asDocument` a template (a .dotx, .xltx
 * or .potx too) takes the document's (workbook's, deck's) content type instead of the
 * template's, as Office makes a new document from a template (the CLI's `convert`,
 * docs/spec/conversions.md, 11).
 */
export function dropMacros(
  bytes: Uint8Array,
  { asDocument = false, generated = false } = {},
): Promise<Uint8Array> {
  return repackage(bytes, asDocument ? AS_DOCUMENT : PLAIN, { dropVba: true, generated })
}

/**
 * A template (.dotx, .dotm, .xltx, .xltm, .potx) as the document Office makes from it, its
 * macros kept: the main part takes the document's (or the macro-enabled document's) content
 * type. Any other package comes back as the same bytes (the CLI's convert into .gladdoc and
 * .gladsheet, docs/spec/conversions.md, 11).
 */
export function templateAsDocument(bytes: Uint8Array): Promise<Uint8Array> {
  return repackage(bytes, TEMPLATE_DOCUMENT, { dropVba: false, generated: false })
}

/**
 * A Word document as the template of its kind, .docx as .dotx and .docm as .dotm, as Docs' Save
 * as type writes it: only the main part's content type changes.
 */
export function documentAsTemplate(bytes: Uint8Array): Promise<Uint8Array> {
  const templates = Object.entries(TEMPLATE_DOCUMENT)
    .filter(([template]) => template.includes('word'))
    .map(([template, document]) => [document, template])
  return repackage(bytes, Object.fromEntries(templates), { dropVba: false, generated: false })
}

/** the package with its main content types mapped by `mainTypes`, the VBA project dropped on request */
async function repackage(
  bytes: Uint8Array,
  mainTypes: Readonly<Record<string, string>>,
  { dropVba, generated }: { dropVba: boolean; generated: boolean },
): Promise<Uint8Array> {
  const { unzipSync, zipSync } = await import('fflate')
  if (!generated) await assertZipInflatesWithinLimits(bytes)
  const parts = unzipSync(bytes)
  const removed = new Set<string>()
  const rewritten = new Map<string, Uint8Array>()
  for (const [rels, data] of Object.entries(parts)) {
    if (!dropVba || !rels.endsWith('.rels')) continue
    const doc = parse(decoder.decode(data))
    if (!doc) continue
    let changed = false
    for (const rel of children(doc.root).filter((el) => localName(el) === 'Relationship')) {
      if (attr(rel, 'Type') !== VBA_PROJECT) continue
      const project = resolveTarget(rels, attr(rel, 'Target') ?? '')
      removed.add(project)
      const own = project.replace(/([^/]+)$/, '_rels/$1.rels')
      const ownDoc = parts[own] && parse(decoder.decode(parts[own]))
      if (ownDoc)
        for (const r of children(ownDoc.root, 'Relationship'))
          if (attr(r, 'TargetMode') !== 'External')
            removed.add(resolveTarget(own, attr(r, 'Target') ?? ''))
      removed.add(own)
      cut(rel)
      changed = true
    }
    if (changed) rewritten.set(rels, encoder.encode(doc.head + serialize(doc.root)))
  }
  const typesText = decoder.decode(parts['[Content_Types].xml'] ?? new Uint8Array())
  // a macro-enabled package without a VBA project still takes the plain content type
  if (!removed.size && !Object.keys(mainTypes).some((type) => typesText.includes(type)))
    return bytes
  const types = parse(typesText)
  if (types) {
    const rels = parse(decoder.decode(parts['_rels/.rels'] ?? new Uint8Array()))?.root
    const main = mainPart(children(types.root), rels ? children(rels) : [], attr, resolveTarget)
    const left = Object.keys(parts).filter((name) => !removed.has(name))
    for (const node of children(types.root)) {
      const type = attr(node, 'ContentType') ?? ''
      // by local name: a prefixed `ct:Override` is as valid as a plain one
      if (localName(node) === 'Override') {
        if (removed.has((attr(node, 'PartName') ?? '').replace(/^\//, ''))) cut(node)
        else if (mainTypes[type]) setAttr(node, 'ContentType', mainTypes[type])
      } else if (localName(node) === 'Default' && type === VBA_CONTENT) {
        const ext = (attr(node, 'Extension') ?? '').toLowerCase()
        if (!left.some((name) => name.toLowerCase().endsWith(`.${ext}`))) cut(node)
      }
    }
    // a Default types other parts too, so a main part typed by one takes an Override of its own
    const own = !main.override && mainTypes[main.contentType ?? '']
    const text = types.head + serialize(types.root)
    const typed = own ? addOverride(text, main.path.slice(1), own) : text
    rewritten.set('[Content_Types].xml', encoder.encode(typed))
  }
  const times = entryTimes(bytes)
  const fallback = times.values().next().value ?? new Date(1980, 0, 1)
  const entries: Record<string, [Uint8Array, { level: 0 | 6; mtime: Date }]> = {}
  for (const [name, data] of Object.entries(parts)) {
    if (removed.has(name) || name.endsWith('/')) continue
    entries[name] = [
      rewritten.get(name) ?? data,
      { level: /\.(xml|rels|bin|vml)$/i.test(name) ? 6 : 0, mtime: times.get(name) ?? fallback },
    ]
  }
  return zipSync(entries)
}
