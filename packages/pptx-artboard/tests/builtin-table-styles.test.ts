// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { describe, expect, it } from 'vitest'
import {
  BUILTIN_TABLE_STYLES,
  builtinTableStyleListXml,
  getBuiltinTableStyleXml,
} from '../src/builtin-table-styles'
import { BUILTIN_TABLE_STYLE_SOURCES } from '../data/table-styles/manifest.mjs'
import { POWERPOINT16_REFERENCE } from '../data/table-styles/powerpoint16-reference.mjs'
import {
  generateBuiltinTableStyles,
  generatedCatalogSource,
} from '../scripts/generate-builtin-table-styles.mjs'

const parser = new XMLParser({ ignoreAttributes: false })
const baseUrl = new URL('../data/table-styles/base-styles.xml', import.meta.url)
const readBases = () => readFile(baseUrl, 'utf8')
const style = (id: string) => parser.parse(getBuiltinTableStyleXml(id)!)['a:tblStyle']
const medium2 = '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}'
const baseIds = new Set(BUILTIN_TABLE_STYLE_SOURCES.map((entry) => entry.baseId))
const values = (xml: string) =>
  [
    ...xml
      .replace(/(<a:wholeTbl>)<a:tcTxStyle[\s\S]*?<\/a:tcTxStyle>/, '$1')
      .matchAll(/<a:schemeClr val="([^"]+)"/g),
  ].map((m) => m[1])

describe('the published PowerPoint built-in table style catalog', () => {
  it('contains exactly the 74 published style IDs with unique XML definitions', () => {
    expect(BUILTIN_TABLE_STYLES).toHaveLength(74)
    expect(baseIds.size).toBe(15)
    expect(new Set(BUILTIN_TABLE_STYLES.map((entry) => entry.id)).size).toBe(74)
    expect(new Set(BUILTIN_TABLE_STYLES.map((entry) => entry.xml)).size).toBe(74)
    expect(BUILTIN_TABLE_STYLES.map(({ id, name }) => ({ id, name }))).toEqual(
      BUILTIN_TABLE_STYLE_SOURCES.map(({ id, name }) => ({ id, name })),
    )
    for (const entry of BUILTIN_TABLE_STYLES) {
      expect(entry.id).toMatch(/^\{[A-F0-9]{8}-(?:[A-F0-9]{4}-){3}[A-F0-9]{12}\}$/)
      expect(XMLValidator.validate(entry.xml)).toBe(true)
      expect(style(entry.id)['@_styleId']).toBe(entry.id)
      expect(style(entry.id)['@_styleName']).toBe(entry.name)
    }
  })

  it('matches all 74 independently recorded PowerPoint 16 XML hashes', () => {
    expect(POWERPOINT16_REFERENCE.styles).toHaveLength(74)
    expect(POWERPOINT16_REFERENCE.styles.filter((entry) => entry.preserveBodyText)).toHaveLength(39)
    for (const reference of POWERPOINT16_REFERENCE.styles)
      expect(
        createHash('sha256').update(getBuiltinTableStyleXml(reference.id)!).digest('hex'),
      ).toBe(reference.sha256)
  })

  it.skipIf(spawnSync('xmllint', ['--version']).status !== 0)(
    'validates all 74 generated definitions against the DrawingML schema',
    () => {
      const schema = fileURLToPath(
        new URL('../../../tools/ooxml-validate/schemas/dml-main.xsd', import.meta.url),
      )
      const validation = spawnSync('xmllint', ['--noout', '--schema', schema, '-'], {
        input: builtinTableStyleListXml(),
        encoding: 'utf8',
      })
      expect(validation.status, validation.stderr).toBe(0)
    },
  )

  it('regenerates the checked-in catalog without network access', async () => {
    const generated = generateBuiltinTableStyles(await readBases(), BUILTIN_TABLE_STYLE_SOURCES)
    expect(generated).toEqual(BUILTIN_TABLE_STYLES)
    expect(await generatedCatalogSource(generated)).toBe(
      await readFile(new URL('../src/builtin-table-styles.generated.ts', import.meta.url), 'utf8'),
    )
  })

  it('retains every base style region and all theme references', async () => {
    const source = parser.parse(await readBases())['a:tblStyleLst']['a:tblStyle']
    expect(source).toHaveLength(15)
    for (const base of source) {
      const actual = style(base['@_styleId'])
      expect({ ...actual, '@_styleName': '' }).toEqual(base)
    }
    const allXml = BUILTIN_TABLE_STYLES.map((entry) => entry.xml).join('')
    for (const region of ['seCell', 'swCell', 'neCell', 'nwCell', 'band2H', 'band2V'])
      expect(allXml).toContain(`<a:${region}>`)
  })

  it('applies all 56 ordinary color replacements while preserving body text', () => {
    const ordinary = BUILTIN_TABLE_STYLE_SOURCES.filter((entry) => entry.replace?.kind === 'all')
    expect(ordinary).toHaveLength(56)
    for (const entry of ordinary) {
      const rule = entry.replace!
      expect(style(entry.id)['a:wholeTbl']['a:tcTxStyle']).toEqual(
        style(entry.baseId)['a:wholeTbl']['a:tcTxStyle'],
      )
      if (rule.kind !== 'all') throw new Error('Expected a simple replacement rule')
      expect(values(getBuiltinTableStyleXml(entry.id)!)).toEqual(
        values(getBuiltinTableStyleXml(entry.baseId)!).map((color) =>
          color === rule.from ? rule.to : color,
        ),
      )
    }
  })

  it('keeps distinct accent bases for Medium Style 3 and Dark Style 1', () => {
    const medium = style('{6E25E649-3F16-4E02-A733-19D2CDBF48F0}')
    const dark = style('{125E5076-3810-47DD-B79F-674D7AD40C01}')
    expect(medium['a:firstRow']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']['@_val']).toBe(
      'accent1',
    )
    expect(dark['a:wholeTbl']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']).toEqual({
      '@_val': 'accent1',
    })
    expect(dark['a:band1H']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']).toEqual({
      '@_val': 'accent1',
      'a:shade': { '@_val': '60000' },
    })
    expect(
      style('{E8034E78-7F5D-4C2E-B375-FC64B27BC917}')['a:wholeTbl']['a:tcStyle']['a:fill'][
        'a:solidFill'
      ]['a:schemeClr'],
    ).toEqual({ '@_val': 'dk1', 'a:tint': { '@_val': '20000' } })
  })

  it('uses paired Dark Style 2 accents while preserving the total-row border', () => {
    const pairs = BUILTIN_TABLE_STYLE_SOURCES.filter((entry) => entry.replace?.kind === 'dark2')
    expect(pairs).toHaveLength(3)
    for (const entry of pairs) {
      const rule = entry.replace!
      if (rule.kind !== 'dark2') throw new Error('Expected paired accents')
      const result = style(entry.id)
      expect(
        result['a:firstRow']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']['@_val'],
      ).toBe(rule.header)
      expect(
        result['a:wholeTbl']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']['@_val'],
      ).toBe(rule.body)
      const top = result['a:lastRow']['a:tcStyle']['a:tcBdr']['a:top']['a:ln']
      expect(top['a:solidFill']['a:schemeClr']['@_val']).toBe('dk1')
      expect(top['@_w']).toBe('50800')
      expect(top['@_cmpd']).toBe('dbl')
    }
  })

  it('retains Medium Style 2 fills, text, banding, and border geometry', () => {
    const result = style(medium2)
    const fill = (region: string) => result[`a:${region}`]['a:tcStyle']['a:fill']['a:solidFill']
    expect(fill('wholeTbl')['a:schemeClr']).toEqual({
      '@_val': 'accent1',
      'a:tint': { '@_val': '20000' },
    })
    expect(fill('band1H')['a:schemeClr']).toEqual({
      '@_val': 'accent1',
      'a:tint': { '@_val': '40000' },
    })
    expect(result['a:firstRow']['a:tcTxStyle']['@_b']).toBe('on')
    expect(result['a:firstRow']['a:tcTxStyle']['a:schemeClr']['@_val']).toBe('lt1')
    expect(result['a:firstRow']['a:tcStyle']['a:tcBdr']['a:bottom']['a:ln']['@_w']).toBe('38100')
  })

  it('retains themed fill, line, and effect references and explicit no-fill overrides', () => {
    const result = style('{3C2FFA5D-87B4-456A-9821-1D502468CF0F}')
    expect(result['a:tblBg']['a:fillRef']['@_idx']).toBe('2')
    expect(result['a:tblBg']['a:effectRef']['@_idx']).toBe('1')
    expect(result['a:wholeTbl']['a:tcStyle']['a:tcBdr']['a:left']['a:lnRef']['@_idx']).toBe('1')
    expect(result['a:wholeTbl']['a:tcStyle']['a:fill']).toHaveProperty('a:noFill')
    expect(
      result['a:band1H']['a:tcStyle']['a:fill']['a:solidFill']['a:schemeClr']['a:alpha'],
    ).toEqual({ '@_val': '40000' })
  })

  it('looks up GUIDs case-insensitively and leaves unknown styles undefined', () => {
    expect(getBuiltinTableStyleXml(` ${medium2.toLowerCase()} `)).toBe(
      getBuiltinTableStyleXml(medium2),
    )
    expect(getBuiltinTableStyleXml('{00000000-0000-0000-0000-000000000000}')).toBeUndefined()
    expect(getBuiltinTableStyleXml('constructor')).toBeUndefined()
    expect(getBuiltinTableStyleXml('')).toBeUndefined()
    expect(Object.isFrozen(BUILTIN_TABLE_STYLES)).toBe(true)
    expect(BUILTIN_TABLE_STYLES.every(Object.isFrozen)).toBe(true)
  })

  it('emits a valid table-style list with deterministic subset ordering', () => {
    const first = BUILTIN_TABLE_STYLES[0]!.id
    const xml = builtinTableStyleListXml([medium2.toLowerCase(), first, medium2, 'unknown'])
    expect(XMLValidator.validate(xml)).toBe(true)
    const root = parser.parse(xml)['a:tblStyleLst']
    expect(root['@_xmlns:a']).toBe('http://schemas.openxmlformats.org/drawingml/2006/main')
    expect(root['@_def']).toBe(medium2)
    expect(root['a:tblStyle'].map((entry: Record<string, string>) => entry['@_styleId'])).toEqual([
      medium2,
      first,
    ])
    expect(parser.parse(builtinTableStyleListXml())['a:tblStyleLst']['a:tblStyle']).toHaveLength(74)
    expect(
      parser.parse(builtinTableStyleListXml([]))['a:tblStyleLst']['a:tblStyle'],
    ).toBeUndefined()
  })

  it('rejects malformed, duplicate, missing-base, and unsupported source records', async () => {
    const baseXml = await readBases()
    const records = () => structuredClone(BUILTIN_TABLE_STYLE_SOURCES)
    expect(() => generateBuiltinTableStyles('<broken>', records())).toThrow()
    const duplicate = records()
    duplicate[1]!.id = duplicate[0]!.id
    expect(() => generateBuiltinTableStyles(baseXml, duplicate)).toThrow(/duplicate/i)
    const missing = records()
    missing[1]!.baseId = '{00000000-0000-0000-0000-000000000000}'
    expect(() => generateBuiltinTableStyles(baseXml, missing)).toThrow(/base/i)
    const invalid = records()
    invalid[0]!.id = 'invalid'
    expect(() => generateBuiltinTableStyles(baseXml, invalid)).toThrow(/guid/i)
    const unknown = records()
    Object.assign(unknown[1]!, { replace: { kind: 'unknown' } })
    expect(() => generateBuiltinTableStyles(baseXml, unknown)).toThrow(/replacement/i)
  })
})
