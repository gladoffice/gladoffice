#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * OOXML schema gate for .pptx files (and, as validateOoxml, .docx and .xlsx).
 *
 * Every PresentationML / DrawingML part is run through Markup Compatibility
 * preprocessing (no extension namespace is "understood": ignorable
 * attributes/elements are dropped, mc:AlternateContent collapses to its
 * Fallback) and validated with xmllint against the ISO/IEC 29500-4
 * Transitional schemas in ./schemas. Parts with an mc:AlternateContent are
 * validated a second time with each one collapsed to its first mc:Choice,
 * the extension namespaces it requires (p14, p15, …: no schema here) taken
 * out, so what the Choice holds in the ISO namespaces is checked too. python-pptx and well-formedness checks
 * cannot see child-order or value-range violations; PowerPoint can, and
 * answers with a repair prompt.
 *
 *   node tools/ooxml-validate/validate-pptx.mjs [--base ORIGINAL.pptx] [--json] FILE.pptx...
 *
 * With --base only problems absent from the original are reported, so a
 * foreign deck's pre-existing quirks do not mask what an edit introduced.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import JSZip from 'jszip'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'

const MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
const AM3D = 'http://schemas.microsoft.com/office/drawing/2017/model3d'
/** the namespaces ./schemas define (and xml:), which a Choice pass keeps */
const SCHEMA_NAMESPACES = new Set([
  'http://www.w3.org/XML/1998/namespace',
  'http://schemas.openxmlformats.org/presentationml/2006/main',
  'http://schemas.openxmlformats.org/drawingml/2006/main',
  'http://schemas.openxmlformats.org/drawingml/2006/chart',
  'http://schemas.openxmlformats.org/drawingml/2006/chartDrawing',
  'http://schemas.openxmlformats.org/drawingml/2006/diagram',
  'http://schemas.openxmlformats.org/drawingml/2006/lockedCanvas',
  'http://schemas.openxmlformats.org/drawingml/2006/picture',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  'http://schemas.openxmlformats.org/officeDocument/2006/sharedTypes',
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  'http://schemas.openxmlformats.org/officeDocument/2006/math',
  'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
  'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing',
])
const SCHEMA_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schemas')
const PART_SCHEMA = [
  [
    /^ppt\/(slides|slideLayouts|slideMasters|notesSlides|notesMasters|handoutMasters|comments)\/[^/]+\.xml$/,
    'pml.xsd',
  ],
  [/^ppt\/(presentation|presProps|viewProps|commentAuthors)\.xml$/, 'pml.xsd'],
  [/^ppt\/charts\/chart[^/]*\.xml$/, 'dml-chart.xsd'],
  // the cached drawing (dsp) is an extension with no schema here
  [/^(ppt|word)\/diagrams\/(data|layout|quickStyle|colors)[^/]*\.xml$/, 'dml-diagram.xsd'],
  [/^ppt\/theme\/theme[^/]*\.xml$/, 'dml-main.xsd'],
  [/^ppt\/tableStyles\.xml$/, 'dml-main.xsd'],
  // WordprocessingML and SpreadsheetML (GladOffice, 2026-11-03: Office compatibility on save)
  [
    /^word\/(?:glossary\/)?(document|styles|settings|numbering|footnotes|endnotes|comments|fontTable|webSettings|header\d*|footer\d*)\.xml$/,
    'wml.xsd',
  ],
  [/^(word|xl)\/charts\/chart[^/]*\.xml$/, 'dml-chart.xsd'],
  [/^(word|xl)\/theme\/theme[^/]*\.xml$/, 'dml-main.xsd'],
  [
    /^xl\/(workbook|styles|sharedStrings|(?:worksheets|tables|comments|pivotTables)\/[^/]+|comments\d*)\.xml$/,
    'sml.xsd',
  ],
  [/^xl\/drawings\/drawing[^/]*\.xml$/, 'dml-spreadsheetDrawing.xsd'],
]

export function xmllintAvailable() {
  return spawnSync('xmllint', ['--version'], { encoding: 'utf8' }).status === 0
}

/** xmldom takes no byte order mark, which Office does */
const parseXml = (xml) => new DOMParser().parseFromString(xml.replace(/^\uFEFF/, ''), 'text/xml')

/**
 * Markup Compatibility preprocessing against the base schema (no extension namespace
 * understood). With `choice`, an mc:AlternateContent collapses to its first mc:Choice
 * instead, and inside it whatever is not in a namespace ./schemas define is taken out.
 */
export function mcePreprocess(xml, { choice = false } = {}) {
  const doc = parseXml(xml)
  /** a Choice's content without the extension namespaces it requires (no schema for them) */
  const known = (el) => {
    for (const attr of Array.from(el.attributes))
      if (attr.namespaceURI && !SCHEMA_NAMESPACES.has(attr.namespaceURI) && attr.prefix !== 'xmlns')
        el.removeAttributeNode(attr)
    for (const child of Array.from(el.childNodes))
      if (child.nodeType === 1) {
        if (child.namespaceURI === MC || SCHEMA_NAMESPACES.has(child.namespaceURI)) known(child)
        else el.removeChild(child)
      }
  }
  const walk = (el, inherited) => {
    const ignorable = new Set(inherited)
    const ign = el.getAttributeNS(MC, 'Ignorable')
    if (ign) {
      for (const prefix of ign.trim().split(/\s+/)) {
        const ns = el.lookupNamespaceURI(prefix)
        if (ns) ignorable.add(ns)
      }
    }
    for (const attr of Array.from(el.attributes)) {
      if (attr.namespaceURI === MC || (attr.namespaceURI && ignorable.has(attr.namespaceURI))) {
        el.removeAttributeNode(attr)
      }
    }
    for (const child of Array.from(el.childNodes)) {
      if (child.nodeType !== 1) continue
      if (child.namespaceURI === MC && child.localName === 'AlternateContent') {
        const fallback = Array.from(child.childNodes).find(
          (n) =>
            n.nodeType === 1 &&
            n.namespaceURI === MC &&
            n.localName === (choice ? 'Choice' : 'Fallback'),
        )
        if (choice && fallback) known(fallback)
        const spliced = fallback ? Array.from(fallback.childNodes) : []
        for (const node of spliced) el.insertBefore(node, child)
        el.removeChild(child)
        for (const node of spliced) if (node.nodeType === 1) walk(node, ignorable)
        continue
      }
      if (child.namespaceURI === MC || (child.namespaceURI && ignorable.has(child.namespaceURI))) {
        el.removeChild(child)
        continue
      }
      walk(child, ignorable)
    }
  }
  walk(doc.documentElement, new Set())
  return new XMLSerializer().serializeToString(doc)
}

/** Validate every schema-mapped part; returns [{ part, message }] (empty when the deck is clean). */
export const validateOoxml = (input) => validatePptx(input)
export async function validatePptx(input) {
  const bytes = typeof input === 'string' ? fs.readFileSync(input) : input
  const zip = await JSZip.loadAsync(bytes)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ooxml-validate-'))
  try {
    const problems = []
    // Well-formedness on the raw bytes of every XML part first: the DOM used for MCE
    // preprocessing silently repairs unbalanced tags, so it must never be what xmllint sees.
    const raw = []
    for (const name of Object.keys(zip.files)) {
      if (!/\.(xml|rels)$/.test(name) || zip.files[name].dir) continue
      const file = path.join(tmp, 'raw__' + name.replace(/\//g, '__'))
      fs.writeFileSync(file, await zip.file(name).async('nodebuffer'))
      raw.push({ name, file })
    }
    const wf = spawnSync('xmllint', ['--noout', '--nonet', ...raw.map((p) => p.file)], {
      encoding: 'utf8',
      maxBuffer: 256 << 20,
    })
    if (wf.error) throw wf.error
    const malformed = new Set()
    // xmllint on Windows ends its lines with CRLF
    for (const line of wf.stderr.split(/\r?\n/)) {
      const m = /^(.*?):(\d+): (.*)$/.exec(line)
      if (!m) continue
      const part = raw.find((p) => p.file === m[1])?.name
      if (!part) continue
      malformed.add(part)
      problems.push({ part, message: m[3] })
    }
    const groups = new Map()
    /** problems only the Choice pass finds */
    const chosen = []
    for (const name of Object.keys(zip.files)) {
      const schema = PART_SCHEMA.find(([re]) => re.test(name))?.[1]
      if (!schema || malformed.has(name)) continue
      const xml = await zip.file(name).async('string')
      if (!groups.has(schema)) groups.set(schema, [])
      const file = path.join(tmp, name.replace(/\//g, '__'))
      fs.writeFileSync(file, mcePreprocess(xml))
      groups.get(schema).push({ name, file })
      // the Choice pass (its problems are named as the part's, once)
      if (!/<mc:AlternateContent\b/.test(xml)) continue
      const chosen = path.join(tmp, 'choice__' + name.replace(/\//g, '__'))
      fs.writeFileSync(chosen, mcePreprocess(xml, { choice: true }))
      groups.get(schema).push({ name, file: chosen, choice: true })
    }
    // A 3D model sits in an mc:Choice, which preprocessing drops: each am3d:model3d is checked
    // on its own against [MS-ODRAWXML]'s schema
    for (const name of Object.keys(zip.files)) {
      if (!/^ppt\/slides\/[^/]+\.xml$/.test(name) || malformed.has(name)) continue
      const doc = parseXml(await zip.file(name).async('string'))
      const models = Array.from(doc.getElementsByTagNameNS(AM3D, 'model3d'))
      models.forEach((model, i) => {
        const file = path.join(tmp, `${name.replace(/\//g, '__')}__model3d${i}.xml`)
        fs.writeFileSync(file, new XMLSerializer().serializeToString(model))
        if (!groups.has('am3d.xsd')) groups.set('am3d.xsd', [])
        groups.get('am3d.xsd').push({ name, file })
      })
    }
    for (const [schema, parts] of groups) {
      const r = spawnSync(
        'xmllint',
        ['--noout', '--nonet', '--schema', schema, ...parts.map((p) => p.file)],
        { cwd: SCHEMA_DIR, encoding: 'utf8', maxBuffer: 256 << 20 },
      )
      if (r.error) throw r.error
      for (const line of r.stderr.split(/\r?\n/)) {
        if (!line || / validates$/.test(line) || / fails to validate$/.test(line)) continue
        const m = /^(.*?):(\d+): (.*)$/.exec(line)
        const from = m ? parts.find((p) => p.file === m[1]) : parts[0]
        const part = from?.name ?? m?.[1]
        ;(from?.choice ? chosen : problems).push({ part, message: m ? m[3] : line })
      }
    }
    // a problem outside the AlternateContent shows in both passes: the plain pass's counts
    const plain = new Set(problems.map((p) => p.part + '\n' + p.message))
    return [...problems, ...chosen.filter((p) => !plain.has(p.part + '\n' + p.message))]
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/**
 * Problems of `edited` not already present in `base`: a multiset difference on (part, message).
 * Parts the base did not have (a duplicated slide carries its source's quirks under a new part
 * name) only report messages the base never produced anywhere.
 */
export function newProblems(base, edited) {
  const byPart = new Map()
  for (const p of base) {
    const k = `${p.part}\n${p.message}`
    byPart.set(k, (byPart.get(k) ?? 0) + 1)
  }
  const baseParts = new Set(base.map((p) => p.part))
  const baseMessages = new Set(base.map((p) => p.message))
  return edited.filter((p) => {
    const k = `${p.part}\n${p.message}`
    const n = byPart.get(k) ?? 0
    if (n > 0) {
      byPart.set(k, n - 1)
      return false
    }
    return baseParts.has(p.part) || !baseMessages.has(p.message)
  })
}

async function main(argv) {
  const files = []
  let base = null
  let json = false
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--base') base = argv[++i]
    else if (argv[i] === '--json') json = true
    else files.push(argv[i])
  }
  if (!files.length) {
    console.error('usage: validate-pptx.mjs [--base ORIGINAL.pptx] [--json] FILE.pptx...')
    return 2
  }
  if (!xmllintAvailable()) {
    console.error('xmllint not found on PATH (install libxml2-utils)')
    return 2
  }
  const baseProblems = base ? await validatePptx(base) : []
  const report = []
  for (const file of files) {
    const all = await validatePptx(file)
    const problems = base ? newProblems(baseProblems, all) : all
    report.push({ file, problems, total: all.length })
  }
  if (json) {
    console.log(JSON.stringify(report))
  } else {
    for (const r of report) {
      console.log(
        `${r.problems.length ? 'FAIL' : 'ok  '} ${r.file} ${r.problems.length}${base ? ` new (${r.total} total)` : ''}`,
      )
      for (const p of r.problems.slice(0, 20)) console.log(`    ${p.part}: ${p.message}`)
    }
  }
  return report.some((r) => r.problems.length) ? 1 : 0
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)))
}
