// SPDX-License-Identifier: Apache-2.0
// Document properties: Info written into a package (docs/spec/document-info.md, Core): only
// `docProps/core.xml` and `app.xml` change, every other part keeps its bytes (the hidden-data
// package's minimal save, then the Office repair). Loaded on use by the saves and the CLI.
import { assertOfficeZip } from './office-zip'
import {
  DOC_INFO_PLACES,
  OFFICE_FIELDS,
  PROPERTY_PARTS,
  fieldElements,
  holdsPlace,
  readOfficeValues,
  toOfficeValues,
  type DocInfo,
  type DocInfoPlace,
  type OfficeValues,
} from './doc-info'
import { writableText } from '@gladoffice/gladformat/metadata'
import { Pkg, removeEl } from './hidden-data/pkg'
import { dropSavedFolders } from './old-content'
import type { Kind } from './package'
import { append, attr, children, escapeText, make, textOf, touch, type El } from './xml'

const NEW_PART = {
  core: {
    name: 'docProps/core.xml',
    xml: '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>',
    type: 'application/vnd.openxmlformats-package.core-properties+xml',
    rel: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
  },
  app: {
    name: 'docProps/app.xml',
    xml: '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"></Properties>',
    type: 'application/vnd.openxmlformats-officedocument.extended-properties+xml',
    rel: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties',
  },
} as const

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

/** A properties part the package lacks, with its relationship and content type. */
function addPart(pkg: Pkg, part: 'core' | 'app'): string {
  const add = NEW_PART[part]
  const encode = (s: string) => new TextEncoder().encode(s)
  pkg.add(add.name, encode(XML_DECL + add.xml))
  const rels = pkg.xml('_rels/.rels')
  if (rels) {
    const ids = new Set(children(rels).map((r) => attr(r, 'Id')))
    let n = ids.size + 1
    while (ids.has(`rId${n}`)) n++
    append(rels, make(rels, `<Relationship Id="rId${n}" Type="${add.rel}" Target="${add.name}"/>`))
  }
  const types = pkg.xml('[Content_Types].xml')
  if (types && !children(types).some((o) => attr(o, 'PartName') === `/${add.name}`))
    append(types, make(types, `<Override PartName="/${add.name}" ContentType="${add.type}"/>`))
  return add.name
}

/** `text` as element content, a CR as a reference so that it reads back (XML 1.0 2.11) */
const content = (text: string) => escapeText(text).replaceAll('\r', '&#13;')

/** `root`'s field at `place` set to `value`; an empty value removes its element. */
function setField(root: El, place: DocInfoPlace, value: string): void {
  const [first, ...rest] = fieldElements(root, place)
  if (first && textOf(first) === value && !rest.length) return
  for (const el of rest) removeEl(el)
  if (!value) {
    if (first) removeEl(first)
  } else if (first) {
    first.kids = [content(value)]
    touch(first)
  } else {
    const prefix = [...root.scope].find(([, ns]) => holdsPlace(ns, place))?.[0]
    const tag =
      prefix === undefined
        ? `${place.prefix}:${place.name}`
        : prefix
          ? `${prefix}:${place.name}`
          : place.name
    const decl = prefix === undefined ? ` xmlns:${place.prefix}="${place.ns}"` : ''
    append(root, make(root, `<${tag}${decl}>${content(value)}</${tag}>`))
  }
}

/**
 * The package with exactly `info` as its Info (docs/spec/document-info.md), as far as Office
 * holds it (lists joined, the primary language; no license or source); the same bytes when
 * it holds it already. An unreadable input raises an error (an input not `generated` is
 * checked against the Office package limits first).
 */
export async function writeDocInfo(
  bytes: Uint8Array,
  kind: Kind,
  info: DocInfo,
  generated = false,
): Promise<Uint8Array> {
  if (!generated) await assertOfficeZip(bytes, kind)
  // the last line of defence: what XML cannot hold would make the part malformed
  const values: OfficeValues = Object.fromEntries(
    Object.entries(toOfficeValues(info)).map(([field, value]) => [field, writableText(value)]),
  )
  const held = readOfficeValues(bytes)
  if (OFFICE_FIELDS.every((field) => (held[field] ?? '') === (values[field] ?? ''))) return bytes
  const pkg = Pkg.open(bytes)
  for (const part of ['core', 'app'] as const) {
    const fields = OFFICE_FIELDS.filter((field) => DOC_INFO_PLACES[field].part === part)
    const name =
      pkg.targets('', PROPERTY_PARTS[part])[0] ??
      (fields.some((field) => values[field]) ? addPart(pkg, part) : undefined)
    const root = name ? pkg.xml(name) : null
    if (root)
      for (const field of fields) setField(root, DOC_INFO_PLACES[field], values[field] ?? '')
  }
  const workbook = kind === 'xlsx' && pkg.xml(pkg.main)
  if (workbook) dropSavedFolders(workbook)
  return pkg.save(kind)
}
