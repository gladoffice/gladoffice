// SPDX-License-Identifier: Apache-2.0
// Small synthetic tests for bugs the corpus sweep and the CLI found.
import { readFileSync } from 'node:fs'
import { dec } from '@gladoffice/gladformat'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkGladsheet, gladsheetToXlsx, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { orders, xlsxOf } from './book'
import { facts } from './compare'
import { HAS_GIT, gitMerge } from './git'
import { SAMPLES } from './samples'

const sheetEntries = (f: GladsheetFiles) =>
  [...f.keys()].filter((k) => k.startsWith('sheets/')).sort()
const nameOf = (f: GladsheetFiles, k: string) => /#sheet name=(\S+)/.exec(dec(f.get(k)!))![1]

/** an xlsx with one part rewritten */
function rewrite(x: Uint8Array, part: string, change: (s: string) => string): Uint8Array {
  const z = unzipSync(x)
  z[part] = strToU8(change(strFromU8(z[part]!)))
  return zipSync(z)
}

describe('regressions', () => {
  it('no entry has a path segment that starts with a dot (folder writers refuse dot-files)', () => {
    for (const p of SAMPLES.slice(0, 12)) {
      const f = xlsxToGladsheet(new Uint8Array(readFileSync(p)))
      for (const k of f.keys())
        expect(
          k.split('/').some((s) => s.startsWith('.')),
          k,
        ).toBe(false)
      expect(f.has('parts/_rels/%2Erels')).toBe(true)
      expect(gladsheetToXlsx(f)).toEqual(gladsheetToXlsx(new Map(f)))
      expect(Object.keys(unzipSync(gladsheetToXlsx(f)))).toContain('_rels/.rels')
    }
  })

  it('a sheet part of the usual pattern is not stored; another name is kept', () => {
    const f = xlsxToGladsheet(xlsxOf(orders({ rows: 3 })))
    for (const k of sheetEntries(f)) expect(dec(f.get(k)!)).not.toContain(' part=')
    const z = unzipSync(xlsxOf(orders({ rows: 3 })))
    z['xl/worksheets/summary.xml'] = z['xl/worksheets/sheet2.xml']!
    delete z['xl/worksheets/sheet2.xml']
    for (const p of ['xl/_rels/workbook.xml.rels', '[Content_Types].xml'])
      z[p] = strToU8(strFromU8(z[p]!).replace('worksheets/sheet2.xml', 'worksheets/summary.xml'))
    const odd = xlsxToGladsheet(zipSync(z))
    const summary = sheetEntries(odd).find((k) => nameOf(odd, k) === 'Summary')!
    expect(dec(odd.get(summary)!)).toContain(' part=xl/worksheets/summary.xml')
    expect(Object.keys(unzipSync(gladsheetToXlsx(odd)))).toContain('xl/worksheets/summary.xml')
  })

  it('a new sheet takes its id from its name, and the other sheets keep their order keys', () => {
    const base = xlsxToGladsheet(xlsxOf(orders({ rows: 3 })))
    const a = xlsxToGladsheet(
      xlsxOf(orders({ rows: 3, added: { at: 1, name: 'Archive', cells: { A1: 'old' } } })),
      { previous: base },
    )
    const fresh = xlsxToGladsheet(
      xlsxOf(orders({ rows: 3, added: { at: 1, name: 'Archive', cells: {} } })),
    )
    const added = sheetEntries(a).find((k) => !base.has(k))!
    expect(nameOf(a, added)).toBe('Archive')
    expect(sheetEntries(fresh)).toContain(added)
    // the sheets around it are unchanged files: the new one sits between their order keys
    for (const k of sheetEntries(base)) expect(dec(a.get(k)!)).toBe(dec(base.get(k)!))
    expect(dec(a.get(added)!)).toContain('order=1500')
    expect(facts(gladsheetToXlsx(a)).sheets).toEqual(
      facts(xlsxOf(orders({ rows: 3, added: { at: 1, name: 'Archive', cells: { A1: 'old' } } })))
        .sheets,
    )
  })

  it.skipIf(!HAS_GIT)('two branches that add a sheet of one name write one file', () => {
    const base = xlsxToGladsheet(xlsxOf(orders({ rows: 3 })))
    const add = (cells: Record<string, string>) =>
      xlsxToGladsheet(xlsxOf(orders({ rows: 3, added: { at: 2, name: 'Archive', cells } })), {
        previous: base,
      })
    // the same sheet: a clean merge into one sheet
    const same = gitMerge(base, add({ A1: 'x' }), add({ A1: 'x' }))
    expect(same.clean).toBe(true)
    expect(checkGladsheet(same.files)).toEqual([])
    expect(Object.keys(facts(gladsheetToXlsx(same.files)).sheets)).toEqual([
      'Orders',
      'Summary',
      'Archive',
    ])
    // different sheets of one name: a conflict in that one file, never two sheets of one name
    const diff = gitMerge(base, add({ A1: 'x' }), add({ A1: 'y' }))
    expect(diff.clean).toBe(false)
    expect(checkGladsheet(diff.files).filter((i) => i.code === 'conflict').length).toBeGreaterThan(
      0,
    )
  })

  it('a Strict workbook keeps its sheets modelled and its own relationship types', () => {
    const strict = (s: string) =>
      s.replace(
        /http:\/\/schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\//g,
        'http://purl.oclc.org/ooxml/officeDocument/relationships/',
      )
    let x = xlsxOf(orders({ rows: 3 }))
    x = rewrite(x, 'xl/_rels/workbook.xml.rels', strict)
    x = rewrite(x, '_rels/.rels', strict)
    const f = xlsxToGladsheet(x)
    for (const k of sheetEntries(f)) expect(dec(f.get(k)!)).not.toContain('#raw')
    const back = gladsheetToXlsx(f)
    expect(strFromU8(unzipSync(back)['xl/_rels/workbook.xml.rels']!)).not.toContain(
      'schemas.openxmlformats.org/officeDocument',
    )
    expect(facts(back)).toEqual(facts(x))
  })

  it('a date cell kept verbatim keeps no address or style index', () => {
    const x = rewrite(xlsxOf(orders({ rows: 3 })), 'xl/worksheets/sheet2.xml', (s) =>
      s.replace(
        '<c r="A3" t="inlineStr"><is><t>Checked by</t></is></c>',
        '<c r="A3" s="2" t="d"><v>2026-11-24</v></c>',
      ),
    )
    const f = xlsxToGladsheet(x)
    const sheet = dec(f.get(sheetEntries(f).find((k) => nameOf(f, k) === 'Summary')!)!)
    expect(sheet).toMatch(/ {2}A ~[0-9a-f]{6} x"<c t=\\"d\\"><v>2026-11-24<\/v><\/c>"/)
    expect(facts(gladsheetToXlsx(f))).toEqual(facts(x))
  })

  it('defined names go after the elements the schema puts before them', () => {
    const x = rewrite(
      xlsxOf(orders({ rows: 3, names: [{ name: 'Rate', ref: 'Summary!$B$2' }] })),
      'xl/workbook.xml',
      (s) =>
        s.replace(
          '<sheets>',
          '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"/><bookViews><workbookView/></bookViews><sheets>',
        ),
    )
    const f = xlsxToGladsheet(x)
    const back = gladsheetToXlsx(f)
    expect(strFromU8(unzipSync(back)['xl/workbook.xml']!)).toMatch(/<\/sheets><definedNames>/)
    const again = xlsxToGladsheet(back)
    for (const [k, v] of f) expect(dec(again.get(k)!), k).toBe(dec(v))
  })

  // Document properties › Info (docs/spec/document-info.md, Editors)
  it("a workbook's company survives the gladsheet round trip", () => {
    const withApp = (props: string) => {
      const z = unzipSync(xlsxOf(orders({ rows: 2 })))
      z['docProps/app.xml'] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>Microsoft Excel</Application>${props}<AppVersion>16.0300</AppVersion></Properties>`,
      )
      z['_rels/.rels'] = strToU8(
        strFromU8(z['_rels/.rels']!).replace(
          '</Relationships>',
          '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>',
        ),
      )
      z['[Content_Types].xml'] = strToU8(
        strFromU8(z['[Content_Types].xml']!).replace(
          '</Types>',
          '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>',
        ),
      )
      return zipSync(z)
    }
    const f = xlsxToGladsheet(withApp('<Manager>Bo</Manager><Company>Acme &amp; Co</Company>'))
    const kept = dec(f.get('parts/docProps/app.xml')!)
    // only what a person typed is stored, not the statistics a save rebuilds
    expect(kept).toContain('<Company>Acme &amp; Co</Company>')
    expect(kept).toContain('<Manager>Bo</Manager>')
    expect(kept).not.toContain('Application')
    const back = unzipSync(gladsheetToXlsx(f))
    expect(strFromU8(back['docProps/app.xml']!)).toContain('<Company>Acme &amp; Co</Company>')
    expect(strFromU8(back['_rels/.rels']!)).toContain('Target="docProps/app.xml"')
    expect(strFromU8(back['[Content_Types].xml']!)).toContain('PartName="/docProps/app.xml"')
    // a workbook whose app.xml holds only statistics stores none, as before
    const plain = xlsxToGladsheet(withApp(''))
    expect(plain.has('parts/docProps/app.xml')).toBe(false)
    expect(unzipSync(gladsheetToXlsx(plain))['docProps/app.xml']).toBeUndefined()
  })
})
