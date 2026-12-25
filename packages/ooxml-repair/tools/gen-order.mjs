// SPDX-License-Identifier: Apache-2.0
// Generates src/order.json: the child order of the property containers Office validates
// strictly, read from the ISO/IEC 29500-4 Transitional schemas in tools/ooxml-validate/schemas.
//   node packages/ooxml-repair/tools/gen-order.mjs
// Each entry is the container's canonical name -> ranks separated by spaces; names that share
// a rank (alternatives of a choice, or a repeated choice) are joined by "|". A child in the
// container's own namespace is written without its prefix.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DOMParser } from '@xmldom/xmldom'

const here = path.dirname(fileURLToPath(import.meta.url))
const SCHEMAS = path.join(here, '../../../tools/ooxml-validate/schemas')
const OUT = path.join(here, '../src/order.json')
const XS = 'http://www.w3.org/2001/XMLSchema'
/** canonical prefixes (the ones the repair code names elements by) */
const PREFIX = {
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w',
  'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing': 'wp',
  'http://schemas.openxmlformats.org/drawingml/2006/main': 'a',
  'http://schemas.openxmlformats.org/drawingml/2006/picture': 'pic',
  'http://schemas.openxmlformats.org/presentationml/2006/main': 'p',
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main': 'x',
  'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing': 'xdr',
}
/** container -> [schema file, complex type]; only containers whose order Office enforces */
const CONTAINERS = {
  'w:pPr': ['wml.xsd', 'CT_PPr'],
  'w:rPr': ['wml.xsd', 'CT_ParaRPr'],
  'w:sectPr': ['wml.xsd', 'CT_SectPr'],
  'w:tblPr': ['wml.xsd', 'CT_TblPr'],
  'w:trPr': ['wml.xsd', 'CT_TrPr'],
  'w:tcPr': ['wml.xsd', 'CT_TcPr'],
  'w:tblBorders': ['wml.xsd', 'CT_TblBorders'],
  'w:tcBorders': ['wml.xsd', 'CT_TcBorders'],
  'w:pBdr': ['wml.xsd', 'CT_PBdr'],
  'w:numPr': ['wml.xsd', 'CT_NumPr'],
  'w:lvl': ['wml.xsd', 'CT_Lvl'],
  'wp:inline': ['dml-wordprocessingDrawing.xsd', 'CT_Inline'],
  'wp:anchor': ['dml-wordprocessingDrawing.xsd', 'CT_Anchor'],
  'pic:pic': ['dml-picture.xsd', 'CT_Picture'],
  'pic:nvPicPr': ['dml-picture.xsd', 'CT_PictureNonVisual'],
  'a:spPr': ['dml-main.xsd', 'CT_ShapeProperties'],
  'a:bodyPr': ['dml-main.xsd', 'CT_TextBodyProperties'],
  'a:pPr': ['dml-main.xsd', 'CT_TextParagraphProperties'],
  'a:rPr': ['dml-main.xsd', 'CT_TextCharacterProperties'],
  'a:ln': ['dml-main.xsd', 'CT_LineProperties'],
  'a:effectLst': ['dml-main.xsd', 'CT_EffectList'],
  'a:tcPr': ['dml-main.xsd', 'CT_TableCellProperties'],
  'p:sp': ['pml.xsd', 'CT_Shape'],
  'p:pic': ['pml.xsd', 'CT_Picture'],
  'x:worksheet': ['sml.xsd', 'CT_Worksheet'],
  'x:sheetPr': ['sml.xsd', 'CT_SheetPr'],
  'x:row': ['sml.xsd', 'CT_Row'],
  'x:c': ['sml.xsd', 'CT_Cell'],
}

const schemas = new Map()
function load(file) {
  if (!schemas.has(file)) {
    const doc = new DOMParser().parseFromString(
      fs.readFileSync(path.join(SCHEMAS, file), 'utf8'),
      'text/xml',
    )
    const root = doc.documentElement
    const defs = new Map()
    for (const el of kids(root)) defs.set(`${el.localName}:${el.getAttribute('name')}`, el)
    const imports = new Map()
    for (const el of kids(root))
      if (el.localName === 'import' && el.getAttribute('schemaLocation'))
        imports.set(el.getAttribute('namespace'), el.getAttribute('schemaLocation'))
    schemas.set(file, { root, defs, imports, ns: root.getAttribute('targetNamespace') })
  }
  return schemas.get(file)
}
const kids = (el) =>
  Array.from(el.childNodes).filter((n) => n.nodeType === 1 && n.namespaceURI === XS)
/** a QName in schema `file` -> [the schema that defines it, its local name, its namespace] */
function resolve(file, qname) {
  const s = load(file)
  const [pre, local] = qname.includes(':') ? qname.split(':') : [null, qname]
  const ns = pre ? s.root.lookupNamespaceURI(pre) : s.ns
  if (ns === s.ns) return [file, local, ns]
  return [s.imports.get(ns), local, ns]
}
const repeated = (el) => (el.getAttribute('maxOccurs') || '1') !== '1'

/** ranks of `el`'s content starting at `start`; returns the next free rank */
function flatten(file, el, start, out, flat) {
  const s = load(file)
  switch (el.localName) {
    case 'complexType':
    case 'complexContent':
      for (const k of kids(el)) start = flatten(file, k, start, out, flat)
      return start
    case 'extension': {
      const [f, local] = resolve(file, el.getAttribute('base'))
      const base = load(f).defs.get(`complexType:${local}`)
      if (base) start = flatten(f, base, start, out, flat)
      for (const k of kids(el)) start = flatten(file, k, start, out, flat)
      return start
    }
    case 'sequence': {
      const together = flat || (repeated(el) && kids(el).length > 1)
      let next = start
      for (const k of kids(el)) {
        const after = flatten(file, k, together ? start : next, out, together)
        next = together ? Math.max(next, after) : after
      }
      return together ? Math.max(next, start + 1) : next
    }
    case 'choice': {
      let next = start + 1
      for (const k of kids(el))
        next = Math.max(next, flatten(file, k, start, out, flat || repeated(el)))
      return repeated(el) ? start + 1 : next
    }
    case 'group': {
      const [f, local] = resolve(file, el.getAttribute('ref'))
      const def = load(f).defs.get(`group:${local}`)
      let next = start
      for (const k of kids(def)) next = flatten(f, k, start, out, flat || repeated(el))
      return next
    }
    case 'element': {
      let ns = s.ns
      let local = el.getAttribute('name')
      if (el.getAttribute('ref')) [, local, ns] = resolve(file, el.getAttribute('ref'))
      const name = `${PREFIX[ns] ?? ns}:${local}`
      if (!out.has(name)) out.set(name, start)
      else if (out.get(name) !== start) console.warn(`${name} at two ranks`)
      return start + 1
    }
    default:
      return start
  }
}

const result = {}
for (const [container, [file, type]] of Object.entries(CONTAINERS)) {
  const out = new Map()
  flatten(file, load(file).defs.get(`complexType:${type}`), 0, out, false)
  const own = container.split(':')[0] + ':'
  const ranks = []
  for (const [name, rank] of out) {
    if (name.endsWith(':extLst')) continue
    ;(ranks[rank] ??= []).push(name.startsWith(own) ? name.slice(own.length) : name)
  }
  result[container] = ranks
    .filter(Boolean)
    .map((r) => r.join('|'))
    .join(' ')
}
fs.writeFileSync(OUT, JSON.stringify(result, null, 1) + '\n')
console.log(`${OUT}: ${fs.statSync(OUT).size} bytes`)
