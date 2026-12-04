// SPDX-License-Identifier: Apache-2.0
// Small synthetic tests for bugs the corpus sweep and the CLI found.
import { readFileSync } from 'node:fs'
import { dec } from '@gladoffice/gladformat'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { checkGladsheet, gladsheetToXlsx, xlsxToGladsheet, type GladsheetFiles } from '../src/index'
import { readXlsx } from '../src/read-xlsx'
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

  it('a shared-string cell in XML the codec keeps verbatim keeps its text', () => {
    // a prefixed sheetData is kept as XML; its cells' string indexes must not outlive the table
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    const z = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    z['xl/worksheets/sheet1.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}" xmlns:x="${MAIN}"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>1</x:v></x:c><x:c r="B1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></worksheet>`,
    )
    z['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN}" count="2" uniqueCount="2"><si><t>First</t></si><si><r><rPr><b/></rPr><t>Bold</t></r><r><t xml:space="preserve"> rest</t></r></si></sst>`,
    )
    z['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    z['[Content_Types].xml'] = strToU8(
      strFromU8(z['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      ),
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(z))))
    const sheet = strFromU8(back['xl/worksheets/sheet1.xml']!)
    const table = back['xl/sharedStrings.xml'] ? strFromU8(back['xl/sharedStrings.xml']) : ''
    const items = table.split('<si>').length - 1
    for (const m of sheet.matchAll(/t="s"[^>]*>\s*<(?:x:)?v>(\d+)</g))
      expect(Number(m[1])).toBeLessThan(items)
    const text = (sheet + table).replace(/<[^>]+>/g, '')
    expect(text).toContain('First')
    expect(text).toContain('Bold rest')
    expect(sheet).toMatch(/<x:c r="A1" t="inlineStr"><x:is><x:r><x:rPr><x:b\/>/)
  })

  it('an inline string keeps its namespace when the table used its prefix for another', () => {
    // the sheet names SpreadsheetML x, the table names a vendor namespace x: the copied
    // declaration must not land on <x:is> and rebind it (retro-hardening review r5)
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    const z = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    z['xl/worksheets/sheet1.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN}" xmlns:x="${MAIN}"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></worksheet>`,
    )
    z['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN}" xmlns:x="urn:example:vendor" count="1" uniqueCount="1"><si><r x:tag="1"><t>Hello</t></r></si></sst>`,
    )
    z['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    z['[Content_Types].xml'] = strToU8(
      strFromU8(z['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      ),
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(z))))
    const sheet = strFromU8(back['xl/worksheets/sheet1.xml']!)
    const is = /<x:is\b[^>]*>[\s\S]*?<\/x:is>/.exec(sheet)?.[0] ?? ''
    expect(is).toContain('Hello')
    // no element in the inline string rebinds x; the vendor attribute keeps its namespace
    expect(is).not.toMatch(/xmlns:x=/)
    const vendor = /xmlns:(\w+)="urn:example:vendor"/.exec(is)?.[1]
    expect(vendor).toBeDefined()
    expect(is).toContain(`${vendor}:tag="1"`)
  })

  const MAIN_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  it.each([
    [
      'prefixed',
      `<x:sst xmlns:x="${MAIN_NS}" count="1" uniqueCount="1"><x:si><x:t>Hello</x:t></x:si></x:sst>`,
    ],
    // the default namespace and x name the same URI: an unprefixed si with a prefixed t
    [
      'mixed-prefix',
      `<sst xmlns="${MAIN_NS}" xmlns:x="${MAIN_NS}" count="1" uniqueCount="1"><si><x:t>Hello</x:t></si></sst>`,
    ],
    // and a rich-text run with a vendor attribute whose namespace is declared on the run
    [
      'mixed-prefix rich-text',
      `<sst xmlns="${MAIN_NS}" xmlns:x="${MAIN_NS}" count="1" uniqueCount="1"><si><x:r xmlns:v="urn:example:vendor" v:tag="1"><x:t>Hello</x:t></x:r></si></sst>`,
    ],
    // the vendor namespace declared on the table, used by a run (retro review round 4)
    [
      'mixed-prefix table-declared',
      `<sst xmlns="${MAIN_NS}" xmlns:x="${MAIN_NS}" xmlns:v="urn:example:vendor" count="1" uniqueCount="1"><si><x:r v:tag="1"><x:t>Hello</x:t></x:r></si></sst>`,
    ],
    [
      'unprefixed table-declared',
      `<sst xmlns="${MAIN_NS}" xmlns:v="urn:example:vendor" count="1" uniqueCount="1"><si><r v:tag="1"><t>Hello</t></r></si></sst>`,
    ],
  ])('a %s shared-string table comes back as valid XML', (_, sst) => {
    const z = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    z['xl/worksheets/sheet1.xml'] = strToU8(
      strFromU8(z['xl/worksheets/sheet1.xml']!).replace(
        /<c r="A1"[^]*?<\/c>/,
        '<c r="A1" t="s"><v>0</v></c>',
      ),
    )
    z['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${sst}`,
    )
    z['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    z['[Content_Types].xml'] = strToU8(
      strFromU8(z['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      ),
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(z))))
    const table = strFromU8(back['xl/sharedStrings.xml']!)
    // every prefix used is declared: the table's own root declares only the default namespace
    expect(table).not.toMatch(/<x:/)
    expect(table).toMatch(/<si(?: xmlns:v="[^"]*")?>(?:<r[^>]*>)?<t>Hello<\/t>/)
    for (const [, prefix] of table.matchAll(/[<\s]([\w.-]+):[\w.-]+(?=[\s=/>])/g))
      if (prefix !== 'xmlns' && prefix !== 'xml') expect(table).toContain(`xmlns:${prefix}=`)
  })

  it('only SpreadsheetML cells are turned inline, not an extension element of the same name', () => {
    const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
    const ext =
      '<extLst><ext uri="{00000000-0000-0000-0000-000000000001}" xmlns:vendor="urn:example:vendor"><vendor:c t="s"><vendor:v>0</vendor:v></vendor:c></ext></extLst>'
    const z = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    z['xl/worksheets/sheet1.xml'] = strToU8(
      strFromU8(z['xl/worksheets/sheet1.xml']!).replace('</worksheet>', `${ext}</worksheet>`),
    )
    z['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN}" count="1" uniqueCount="1"><si><t>Hello</t></si></sst>`,
    )
    z['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(z))))
    expect(strFromU8(back['xl/worksheets/sheet1.xml']!)).toContain(
      '<vendor:c t="s"><vendor:v>0</vendor:v></vendor:c>',
    )
  })

  /** a one-sheet xlsx with `sheet` as its sheet part and `sst` as its shared-string table */
  function withTable(sheet: string, sst: string): Uint8Array {
    const z = unzipSync(xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }))
    z['xl/worksheets/sheet1.xml'] = strToU8(sheet)
    z['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>${sst}`,
    )
    z['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    z['[Content_Types].xml'] = strToU8(
      strFromU8(z['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      ),
    )
    return zipSync(z)
  }
  const sheetOf = (cells: string, close = '</worksheet>') =>
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN_NS}"><sheetData><row r="1">${cells}</row></sheetData>${close}`

  it('a vendor si in another namespace takes no shared-string index', () => {
    const x = withTable(
      sheetOf('<c r="A1" t="s"><v>0</v></c>'),
      `<sst xmlns="${MAIN_NS}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:v="urn:example:vendor" mc:Ignorable="v" count="1" uniqueCount="1"><v:si><t>Vendor</t></v:si><si><t>First</t></si></sst>`,
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(x)))
    const sheet = strFromU8(back['xl/worksheets/sheet1.xml']!)
    const table = strFromU8(back['xl/sharedStrings.xml']!)
    const index = Number(/<c r="A1" t="s"><v>(\d+)<\/v>/.exec(sheet)![1])
    expect(table.split('<si>')[index + 1]).toContain('First')
    expect(table).not.toContain('Vendor')
  })

  it('a raw sheet that keeps its shared-string indexes keeps the table', () => {
    // not well-formed: the sheet rides verbatim, its index into the table unchanged
    const x = withTable(
      sheetOf('<c r="A1" t="s"><v>0</v></c>', ''),
      `<sst xmlns="${MAIN_NS}" count="1" uniqueCount="1"><si><t>First</t></si></sst>`,
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(x)))
    expect(strFromU8(back['xl/worksheets/sheet1.xml']!)).toContain('<c r="A1" t="s"><v>0</v></c>')
    expect(strFromU8(back['xl/sharedStrings.xml']!)).toMatch(/<si>\s*<t>First<\/t>\s*<\/si>/)
    const rels = strFromU8(back['xl/_rels/workbook.xml.rels']!)
    expect(rels.match(/relationships\/sharedStrings"/g)).toHaveLength(1)
  })

  it.each([
    [
      'macrosheet',
      'http://schemas.microsoft.com/office/2006/relationships/xlMacrosheet',
      'application/vnd.ms-excel.macrosheet+xml',
      'xm:macrosheet',
      'macrosheets',
    ],
    [
      'dialogsheet',
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/dialogsheet',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.dialogsheet+xml',
      'dialogsheet',
      'dialogsheets',
    ],
  ])('a %s kept verbatim keeps its shared-string text', (_, relType, contentType, root, dir) => {
    // sheet 1 is modelled ("Old" at index 1); sheet 2 rides verbatim and keeps index 0
    const x = unzipSync(
      withTable(
        sheetOf('<c r="A1" t="s"><v>1</v></c>'),
        `<sst xmlns="${MAIN_NS}" count="2" uniqueCount="2"><si><t>Macro label</t></si><si><t>Old</t></si></sst>`,
      ),
    )
    const wb = strFromU8(x['xl/workbook.xml']!)
    x['xl/workbook.xml'] = strToU8(
      wb.replace('</sheets>', '<sheet name="Macro1" sheetId="2" r:id="rId7"/></sheets>'),
    )
    x['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(x['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        `<Relationship Id="rId7" Type="${relType}" Target="${dir}/sheet1.xml"/></Relationships>`,
      ),
    )
    x['[Content_Types].xml'] = strToU8(
      strFromU8(x['[Content_Types].xml']!).replace(
        '</Types>',
        `<Override PartName="/xl/${dir}/sheet1.xml" ContentType="${contentType}"/></Types>`,
      ),
    )
    x[`xl/${dir}/sheet1.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><${root} xmlns="${MAIN_NS}" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row></sheetData></${root}>`,
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(x))))
    const items = strFromU8(back['xl/sharedStrings.xml']!).split('<si>').slice(1)
    const textOf = (part: string) => {
      const sheet = strFromU8(back[part]!)
      const index = /<c r="A1"[^>]*t="s"[^>]*><v>(\d+)<\/v>/.exec(sheet)
      return index ? items[Number(index[1])] : /<c r="A1"[^>]*>(.*?)<\/c>/.exec(sheet)?.[1]
    }
    const kept = Object.keys(back).find((p) => p.startsWith(`xl/${dir}/`) && p.endsWith('.xml'))!
    expect(textOf(kept)).toContain('Macro label')
    expect(textOf('xl/worksheets/sheet1.xml')).toContain('Old')
  })

  it.each(['&#115;', '&#x73;'])(
    'a macrosheet whose cell says t="%s" alone keeps its shared-string text',
    (t) => {
      // sheet 1 has no string cell: only the macrosheet needs the table
      const x = unzipSync(
        withTable(
          sheetOf('<c r="A1"><v>1</v></c>'),
          `<sst xmlns="${MAIN_NS}" count="1" uniqueCount="1"><si><t>Macro label</t></si></sst>`,
        ),
      )
      x['xl/workbook.xml'] = strToU8(
        strFromU8(x['xl/workbook.xml']!).replace(
          '</sheets>',
          '<sheet name="Macro1" sheetId="2" r:id="rId7"/></sheets>',
        ),
      )
      x['xl/_rels/workbook.xml.rels'] = strToU8(
        strFromU8(x['xl/_rels/workbook.xml.rels']!).replace(
          '</Relationships>',
          '<Relationship Id="rId7" Type="http://schemas.microsoft.com/office/2006/relationships/xlMacrosheet" Target="macrosheets/sheet1.xml"/></Relationships>',
        ),
      )
      x['[Content_Types].xml'] = strToU8(
        strFromU8(x['[Content_Types].xml']!).replace(
          '</Types>',
          '<Override PartName="/xl/macrosheets/sheet1.xml" ContentType="application/vnd.ms-excel.macrosheet+xml"/></Types>',
        ),
      )
      x['xl/macrosheets/sheet1.xml'] = strToU8(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xm:macrosheet xmlns="${MAIN_NS}" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><sheetData><row r="1"><c r="A1" t="${t}"><v>0</v></c></row></sheetData></xm:macrosheet>`,
      )
      const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(x))))
      const part = Object.keys(back).find((p) => /^xl\/macrosheets\/.*\.xml$/.test(p))!
      const cell = /<c r="A1"[^>]*>(.*?)<\/c>/.exec(strFromU8(back[part]!))![1]!
      const table = back['xl/sharedStrings.xml'] && strFromU8(back['xl/sharedStrings.xml'])
      const index = /^<v>(\d+)<\/v>$/.exec(cell)
      expect(index ? table?.split('<si>')[Number(index[1]) + 1] : cell).toContain('Macro label')
    },
  )

  it('a kept table and modelled string cells export as one table with one relationship', () => {
    // sheet 1 does not parse and keeps its index 0; sheet 2 is modelled and has a string
    const z = unzipSync(
      xlsxOf({
        sheets: [
          { name: 'S', cells: { A1: 1 } },
          { name: 'T', cells: { A1: 'Model' } },
        ],
      }),
    )
    const x = { ...z }
    x['xl/worksheets/sheet1.xml'] = strToU8(sheetOf('<c r="A1" t="s"><v>0</v></c>', ''))
    x['xl/sharedStrings.xml'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="${MAIN_NS}" xmlns:v="urn:example:vendor" count="1" uniqueCount="1"><v:si><t>Vendor</t></v:si><si><t>First</t></si></sst>`,
    )
    x['xl/_rels/workbook.xml.rels'] = strToU8(
      strFromU8(z['xl/_rels/workbook.xml.rels']!).replace(
        '</Relationships>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
      ),
    )
    x['[Content_Types].xml'] = strToU8(
      strFromU8(z['[Content_Types].xml']!).replace(
        '</Types>',
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      ),
    )
    const back = unzipSync(gladsheetToXlsx(xlsxToGladsheet(zipSync(x))))
    const table = strFromU8(back['xl/sharedStrings.xml']!)
    const items = table.split('<si>').slice(1)
    const textAt = (sheet: string) =>
      items[Number(/<c r="A1"[^>]*t="s"[^>]*><v>(\d+)<\/v>/.exec(sheet)![1])]
    expect(textAt(strFromU8(back['xl/worksheets/sheet1.xml']!))).toContain('First')
    expect(textAt(strFromU8(back['xl/worksheets/sheet2.xml']!))).toContain('Model')
    expect(table).not.toContain('Vendor')
    const rels = strFromU8(back['xl/_rels/workbook.xml.rels']!)
    expect(rels.match(/relationships\/sharedStrings"/g)).toHaveLength(1)
    const types = strFromU8(back['[Content_Types].xml']!)
    expect(types.match(/sharedStrings\+xml/g)).toHaveLength(1)
    expect(Object.keys(back).filter((p) => /sharedStrings/i.test(p))).toEqual([
      'xl/sharedStrings.xml',
    ])
  })

  it('shared strings past the inline limit stay indexed and the table is kept', () => {
    // a prefixed sheetData is kept as XML, its shared strings inlined, up to a limit
    const x = withTable(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${MAIN_NS}" xmlns:x="${MAIN_NS}"><x:sheetData><x:row r="1"><x:c r="A1" t="s"><x:v>0</x:v></x:c><x:c r="B1" t="s"><x:v>0</x:v></x:c></x:row></x:sheetData></worksheet>`,
      `<sst xmlns="${MAIN_NS}" count="2" uniqueCount="1"><si><t>A long enough string</t></si></sst>`,
    )
    const inlined = readXlsx(x, false, new Map())
    expect(inlined.wb.parts.has('xl/sharedStrings.xml')).toBe(false)
    const over = readXlsx(x, false, new Map(), undefined, false, 30)
    const sheet = over.wb.sheets[0]!
    expect(sheet.raw).toContain('<x:c r="A1" t="s"><x:v>0</x:v></x:c>')
    expect(over.wb.parts.get('xl/sharedStrings.xml')).toContain('A long enough string')
    expect(over.wb.parts.get('xl/_rels/workbook.xml.rels')).toContain(
      'relationships/sharedStrings"',
    )
  })

  it('a frozen pane with a split that is not a finite number does not hang the reader', () => {
    const x = rewrite(
      xlsxOf({ sheets: [{ name: 'S', cells: { A1: 1 } }] }),
      'xl/worksheets/sheet1.xml',
      (s) =>
        s.replace(
          '<sheetData>',
          '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1e400" ySplit="2" state="frozen"/></sheetView></sheetViews><sheetData>',
        ),
    )
    const f = xlsxToGladsheet(x)
    expect(strFromU8(unzipSync(gladsheetToXlsx(f))['xl/worksheets/sheet1.xml']!)).toContain(
      'topLeftCell="A3"',
    )
  }, 5000)
})
