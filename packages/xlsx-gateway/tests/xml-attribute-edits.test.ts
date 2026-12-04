// SPDX-License-Identifier: Apache-2.0
// Attribute edits in worksheet and workbook XML go through one tag reader
// (@gladoffice/platform/xml-tag): either quote style, character references, comments
// skipped, prefixes resolved by binding (docs/spec/editors/spreadsheet.md, XML edits).
import { describe, expect, it } from 'vitest'
import {
  ensureFullCalcOnLoad,
  hasFullCalcOnLoad,
  patchFormulaCachedValue,
} from '../src/gateway/xlsx-core'
import { normalizeOoxmlPartPrefix } from '../src/gateway/xlsx-namespace'

const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

describe('the cached value of a formula cell', () => {
  it('replaces a single-quoted type rather than writing a second one', () => {
    const cell = `<c r="B1" t='str'><f>IF(A1,"yes","no")</f><v>yes</v></c>`
    expect(patchFormulaCachedValue(cell, 'B1', 'no')).toBe(
      `<c r="B1" t="str"><f>IF(A1,"yes","no")</f><v>no</v></c>`,
    )
    expect(patchFormulaCachedValue(cell, 'B1', 3)).toBe(
      `<c r="B1"><f>IF(A1,"yes","no")</f><v>3</v></c>`,
    )
  })

  it('removes the value and its type for no result', () => {
    expect(patchFormulaCachedValue(`<c r='B1' s="2" t="n"><f>A1</f><v>1</v></c>`, 'B1', null)).toBe(
      `<c r='B1' s="2"><f>A1</f></c>`,
    )
  })

  it('never touches an array or data-table formula, however its type is spelled', () => {
    for (const cell of [
      `<c r="A20"><f t="arr&#97;y" ref="A20">SEQUENCE(2)</f><v/></c>`,
      `<c r="A20"><f t='array' ref='A20'>SEQUENCE(2)</f><v>1</v></c>`,
      `<c r="A20"><f t="dataTable" ref="A20:B3" dt2D="1" r1="A1" r2="B1"/><v>4</v></c>`,
    ]) {
      expect(patchFormulaCachedValue(cell, 'A20', 42)).toBe(cell)
      expect(patchFormulaCachedValue(cell, 'A20', null)).toBe(cell)
    }
  })
})

describe('fullCalcOnLoad', () => {
  const workbook = (calc: string) =>
    `<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="A" sheetId="1" r:id="rId1"/></sheets>${calc}</workbook>`

  it('sets the real calcPr, never one in a comment', () => {
    const xml = workbook(`<!-- <calcPr/> example --><calcPr fullCalcOnLoad="0"/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toContain('<!-- <calcPr/> example -->')
    expect(out).toContain('<calcPr fullCalcOnLoad="1"/>')
    expect(hasFullCalcOnLoad(out)).toBe(true)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })

  it('sets a calcPr in a locally bound prefix, never adding a second one', () => {
    const xml = workbook(`<x:calcPr xmlns:x='${MAIN}' fullCalcOnLoad='0'/>`)
    const out = ensureFullCalcOnLoad(xml)
    expect(out.match(/calcPr/g)).toHaveLength(1)
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('adds a calcPr in the root element prefix when the workbook has none', () => {
    const xml = `<x:workbook xmlns:x='${MAIN}'><x:sheets/></x:workbook>`
    const out = ensureFullCalcOnLoad(xml)
    expect(out).toBe(
      `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="1"/></x:workbook>`,
    )
    expect(hasFullCalcOnLoad(out)).toBe(true)
  })

  it('leaves markup it cannot read unchanged, and says the flag is not set', () => {
    const xml = workbook('<calcPr fullCalcOnLoad="0"')
    expect(ensureFullCalcOnLoad(xml)).toBe(xml)
    expect(hasFullCalcOnLoad(xml)).toBe(false)
  })
})

describe('namespace prefixes', () => {
  it('normalizes a root prefix bound in single quotes', () => {
    const xml = `<x:workbook xmlns:x='${MAIN}'><x:sheets/><x:calcPr fullCalcOnLoad="0"/></x:workbook>`
    const out = normalizeOoxmlPartPrefix(xml)
    expect(out).toContain('<calcPr fullCalcOnLoad="0"/>')
    expect(out).toMatch(new RegExp(`<workbook xmlns="${MAIN}"`))
  })

  it('leaves a part alone where the prefix is bound to another namespace inside', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}"><x:sheets/><x:extra xmlns:x='urn:other'/></x:workbook>`
    expect(normalizeOoxmlPartPrefix(xml)).toBe(xml)
  })

  it('binds r: once on the root, whatever quotes the input used', () => {
    const xml = `<x:workbook xmlns:x="${MAIN}" xmlns:r='${REL}'><x:sheets/></x:workbook>`
    const root = /<workbook\b[^>]*>/.exec(normalizeOoxmlPartPrefix(xml))?.[0] ?? ''
    expect(root.match(/xmlns:r/g)).toHaveLength(1)
  })
})
