// SPDX-License-Identifier: Apache-2.0
// Generate the published Microsoft catalog from its 15 base XML definitions.
// No network access; the inputs and their attribution are checked in together.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLBuilder, XMLParser, XMLValidator } from 'fast-xml-parser'
import { format } from 'prettier'
import { BUILTIN_TABLE_STYLE_SOURCES } from '../data/table-styles/manifest.mjs'

/** @typedef {import('../data/table-styles/manifest.mjs').StyleSource} StyleSource */
/** @typedef {import('../data/table-styles/manifest.mjs').ColorReplacement} ColorReplacement */
/** @typedef {{ id: string, name: string, xml: string }} BuiltinStyle */
/** @typedef {{ [key: string]: XmlElement[] | Record<string, string> }} XmlElement */

const GUID = /^\{[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}\}$/
const ACCENT = /^accent[1-6]$/
const DRAWINGML = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const parser = new XMLParser({
  ignoreAttributes: false,
  preserveOrder: true,
  parseTagValue: false,
})
const builder = new XMLBuilder({
  ignoreAttributes: false,
  preserveOrder: true,
  suppressEmptyNode: true,
})

/** @param {ColorReplacement | undefined} rule */
function validateReplacement(rule) {
  if (rule === undefined) return
  if (rule.kind === 'all' && ['accent1', 'tx1', 'dk1'].includes(rule.from) && ACCENT.test(rule.to))
    return
  if (
    rule.kind === 'dark2' &&
    ['accent1', 'accent3', 'accent5'].includes(rule.body) &&
    rule.header === `accent${Number(rule.body.slice(-1)) + 1}`
  )
    return
  throw new Error(`Unsupported color replacement: ${JSON.stringify(rule)}`)
}

/**
 * Replace only scheme-color values, keeping references and transforms intact.
 * @param {XmlElement} node
 * @param {ColorReplacement} rule
 * @param {string[]} path
 */
function replaceColors(node, rule, path = []) {
  for (const [tag, children] of Object.entries(node)) {
    if (tag === ':@' || !Array.isArray(children)) continue
    const here = [...path, tag]
    const attrs = /** @type {Record<string, string> | undefined} */ (node[':@'])
    if (tag === 'a:schemeClr' && attrs) {
      // PowerPoint preserves the whole-table text color during recoloring.
      // This experimentally checked correction to MS-OE376 is documented with
      // all 74 reference hashes in data/table-styles/powerpoint16-reference.mjs.
      if (here.includes('a:wholeTbl') && here.includes('a:tcTxStyle')) continue
      const color = attrs['@_val']
      if (rule.kind === 'all' && color === rule.from) attrs['@_val'] = rule.to
      if (rule.kind === 'dark2' && color === 'dk1') {
        const totalBorder =
          here.includes('a:lastRow') && here.includes('a:tcBdr') && here.includes('a:top')
        if (!totalBorder) attrs['@_val'] = here.includes('a:firstRow') ? rule.header : rule.body
      }
    }
    for (const child of children) replaceColors(child, rule, here)
  }
}

/**
 * Expand all 74 documented catalog entries. Reject bad source data instead of
 * silently producing a smaller or partially approximated catalog.
 * @param {string} baseXml
 * @param {readonly StyleSource[]} records
 * @returns {BuiltinStyle[]}
 */
export function generateBuiltinTableStyles(baseXml, records) {
  if (/<!DOCTYPE|<!ENTITY/i.test(baseXml) || XMLValidator.validate(baseXml) !== true)
    throw new Error('Invalid base table-style XML')
  /** @type {XmlElement[]} */
  const document = parser.parse(baseXml)
  const root = document.find((node) => Array.isArray(node['a:tblStyleLst']))
  if (!root || root[':@']?.['@_xmlns:a'] !== DRAWINGML)
    throw new Error('Missing DrawingML base table-style list')
  const children = /** @type {XmlElement[]} */ (root['a:tblStyleLst'])
  /** @type {Map<string, XmlElement>} */
  const bases = new Map()
  for (const node of children) {
    if (!Array.isArray(node['a:tblStyle'])) throw new Error('Unexpected base table-style element')
    const id = node[':@']?.['@_styleId']
    if (typeof id !== 'string' || !GUID.test(id)) throw new Error('Invalid base style GUID')
    if (bases.has(id)) throw new Error(`Duplicate base style GUID: ${id}`)
    bases.set(id, node)
  }
  if (bases.size !== 15 || records.length !== 74)
    throw new Error('The published catalog requires 15 bases and 74 style records')
  const ids = new Set()
  const usedBases = new Set()
  const styles = records.map((record) => {
    if (!GUID.test(record.id)) throw new Error(`Invalid style GUID: ${record.id}`)
    if (ids.has(record.id)) throw new Error(`Duplicate style GUID: ${record.id}`)
    ids.add(record.id)
    if (typeof record.name !== 'string' || !record.name.trim())
      throw new Error('Missing style name')
    const base = bases.get(record.baseId)
    if (!base) throw new Error(`Missing base style: ${record.baseId}`)
    usedBases.add(record.baseId)
    validateReplacement(record.replace)
    if ((record.id === record.baseId) !== (record.replace === undefined))
      throw new Error(`A derived style must specify a color replacement: ${record.id}`)
    const node = structuredClone(base)
    const attrs = /** @type {Record<string, string>} */ (node[':@'])
    attrs['@_styleId'] = record.id
    attrs['@_styleName'] = record.name
    if (record.replace) replaceColors(node, record.replace)
    const xml = builder.build([node])
    if (XMLValidator.validate(xml) !== true) throw new Error(`Invalid generated XML: ${record.id}`)
    return { id: record.id, name: record.name, xml }
  })
  if (usedBases.size !== bases.size || [...bases.keys()].some((id) => !ids.has(id)))
    throw new Error('Every base style must appear in the catalog')
  return styles
}

/** @param {readonly BuiltinStyle[]} styles */
export async function generatedCatalogSource(styles) {
  return format(
    `// SPDX-License-Identifier: Apache-2.0 AND LicenseRef-Microsoft-Open-Specifications
// Generated by scripts/generate-builtin-table-styles.mjs. Do not edit by hand.
// XML definitions: Copyright Microsoft Corporation. Open Specifications permission.
// See data/table-styles/README.md and data/table-styles/MICROSOFT-LICENSE.txt.
export const BUILTIN_TABLE_STYLE_DATA: readonly {
  readonly id: string
  readonly name: string
  readonly xml: string
}[] = ${JSON.stringify(styles)}\n`,
    { parser: 'typescript', semi: false, singleQuote: true, trailingComma: 'all', printWidth: 100 },
  )
}

async function main() {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check'))
    throw new Error('Usage: node generate-builtin-table-styles.mjs [--check]')
  const bases = await readFile(
    new URL('../data/table-styles/base-styles.xml', import.meta.url),
    'utf8',
  )
  const styles = generateBuiltinTableStyles(bases, BUILTIN_TABLE_STYLE_SOURCES)
  const target = new URL('../src/builtin-table-styles.generated.ts', import.meta.url)
  const source = await generatedCatalogSource(styles)
  if (args[0] === '--check') {
    if ((await readFile(target, 'utf8')) !== source)
      throw new Error('Built-in table-style catalog is stale; run the generator without --check')
    console.log('Built-in table-style catalog is current: 74 styles from 15 bases')
  } else {
    await writeFile(target, source)
    console.log('Generated 74 built-in table styles from 15 bases')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
