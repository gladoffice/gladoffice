// SPDX-License-Identifier: Apache-2.0
// Entry names renamed to the spelling the package's relationships use (xlsx-gateway/src/glad/part-case.ts;
// docs/spec/editors/spreadsheet.md, Part names in any letter case).
import { expect, it } from 'vitest'
import { unzipSync, zipSync } from 'fflate'
import { blankXlsxBuffer } from '@gladoffice/xlsx-gateway/glad/csv-import'
import { partCaseRenames, renameZipEntries } from '@gladoffice/xlsx-gateway/glad/part-case'
import { partCaseFixed } from '@gladoffice/xlsx-gateway/glad/part-case-check'
import { sheetsTasks } from '../src/web/engine-tasks'

async function renamed(bytes: Uint8Array) {
  const entries = unzipSync(bytes)
  const renames = await partCaseRenames(
    Object.keys(entries),
    async (names) => new Map(names.map((name) => [name, new TextDecoder().decode(entries[name])])),
  )
  return { renames, out: renameZipEntries(bytes, renames) }
}

it("a mis-cased worksheet part alone is renamed to its relationship's spelling", async () => {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  const sheet = parts['xl/worksheets/sheet1.xml']!
  delete parts['xl/worksheets/sheet1.xml']
  parts['xl/worksheets/Sheet1.xml'] = sheet
  const bytes = zipSync(parts)
  const { renames, out } = await renamed(bytes)
  expect([...renames]).toEqual([['xl/worksheets/Sheet1.xml', 'xl/worksheets/sheet1.xml']])
  expect(out.length).toBe(bytes.length)
  const after = unzipSync(out)
  expect(after['xl/worksheets/sheet1.xml']).toEqual(sheet)
  expect(after['xl/worksheets/Sheet1.xml']).toBeUndefined()
  // the input is left as it was
  expect(Object.keys(unzipSync(bytes))).toContain('xl/worksheets/Sheet1.xml')
})

it('a well-spelled workbook needs no rename', async () => {
  const { renames } = await renamed(new Uint8Array(await blankXlsxBuffer('Data')))
  expect(renames.size).toBe(0)
})

/** the blank workbook's parts with `edit` applied (name → text) */
async function blankWith(edit: (parts: Record<string, Uint8Array>) => void) {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  edit(parts)
  return zipSync(parts)
}
const text = (bytes: Uint8Array | undefined) => new TextDecoder().decode(bytes)
const replaceIn = (parts: Record<string, Uint8Array>, name: string, from: string, to: string) => {
  const before = text(parts[name])
  expect(before).toContain(from)
  parts[name] = new TextEncoder().encode(before.replace(from, to))
}

it('an override never renames a part a relationship already found by its exact name', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      replaceIn(
        parts,
        '[Content_Types].xml',
        'PartName="/xl/workbook.xml"',
        'PartName="/xl/WorkBook.xml"',
      )
      replaceIn(
        parts,
        '[Content_Types].xml',
        'PartName="/xl/worksheets/sheet1.xml"',
        'PartName="/xl/worksheets/Sheet1.xml"',
      )
    }),
  )
  expect(renames.size).toBe(0)
})

it('the parts the readers name directly keep their standard spelling', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      replaceIn(parts, '_rels/.rels', 'Target="xl/workbook.xml"', 'Target="xl/WorkBook.xml"')
      replaceIn(parts, 'xl/_rels/workbook.xml.rels', 'Target="styles.xml"', 'Target="Styles.xml"')
    }),
  )
  expect(renames.size).toBe(0)
})

it('a mis-cased standard part is renamed to its standard spelling', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      parts['xl/Styles.xml'] = parts['xl/styles.xml']!
      delete parts['xl/styles.xml']
      replaceIn(parts, 'xl/_rels/workbook.xml.rels', 'Target="styles.xml"', 'Target="Styles.xml"')
    }),
  )
  expect([...renames]).toEqual([['xl/Styles.xml', 'xl/styles.xml']])
})

it('a worksheet stored under a fixed part name keeps the name its relationship gives it', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      // no stylesheet: the worksheet itself is stored and named as Styles.xml
      delete parts['xl/styles.xml']
      parts['xl/Styles.xml'] = parts['xl/worksheets/sheet1.xml']!
      delete parts['xl/worksheets/sheet1.xml']
      const rels = text(parts['xl/_rels/workbook.xml.rels'])
      parts['xl/_rels/workbook.xml.rels'] = new TextEncoder().encode(
        rels
          .replace(/<Relationship\b[^>]*\/styles"[^>]*\/>/, '')
          .replace('Target="worksheets/sheet1.xml"', 'Target="Styles.xml"'),
      )
    }),
  )
  expect(renames.size).toBe(0)
})

it('targets resolve from the stored name of the part that holds the relationship', async () => {
  // the root relationship's folder spelling does not leak into the workbook's targets
  const { renames } = await renamed(
    await blankWith((parts) => {
      replaceIn(parts, '_rels/.rels', 'Target="xl/workbook.xml"', 'Target="XL/workbook.xml"')
    }),
  )
  expect(renames.size).toBe(0)
})

it('many case variants of one name are grouped in linear time and none is renamed', async () => {
  // bit k of i capitalises the k-th character of a name with only letters before the 17th
  const names = Array.from({ length: 50_000 }, (_, i) =>
    [...'xlworksheetsheetone.xml'].map((c, at) => ((i >> at) & 1 ? c.toUpperCase() : c)).join(''),
  )
  const started = performance.now()
  const renames = await partCaseRenames([...names, '[Content_Types].xml'], async () => new Map())
  expect(renames.size).toBe(0)
  // Hang guard: grouping 50,000 names takes milliseconds; pairing them takes minutes
  expect(performance.now() - started).toBeLessThan(2_000)
})

it('a content-type override names a part no relationship reaches', async () => {
  const parts = unzipSync(new Uint8Array(await blankXlsxBuffer('Data')))
  parts['xl/Extra.xml'] = new TextEncoder().encode('<extra/>')
  const types = new TextDecoder().decode(parts['[Content_Types].xml'])
  parts['[Content_Types].xml'] = new TextEncoder().encode(
    types.replace(
      '</Types>',
      '<Override PartName="/xl/extra.xml" ContentType="application/xml"/></Types>',
    ),
  )
  const { renames } = await renamed(zipSync(parts))
  expect([...renames]).toEqual([['xl/Extra.xml', 'xl/extra.xml']])
})

/** partCaseFixed over the entries of `bytes`, recording what it reads */
async function fixed(bytes: Uint8Array) {
  const entries = unzipSync(bytes)
  const reads: string[][] = []
  const out = await partCaseFixed(bytes, async (_bytes, names) => {
    reads.push([...names])
    return names.map((name) => ({ name, bytes: entries[name]! }))
  })
  return { out, reads }
}

it('a well-spelled workbook reads only its relationship parts', async () => {
  const { out, reads } = await fixed(new Uint8Array(await blankXlsxBuffer('Data')))
  expect(out).toBeNull()
  expect(reads).toEqual([['_rels/.rels', 'xl/_rels/workbook.xml.rels']])
})

it('a lowercase standard part is renamed to the standard spelling its readers open', async () => {
  const bytes = await blankWith((parts) => {
    parts['xl/sharedstrings.xml'] = parts['xl/sharedStrings.xml']!
    delete parts['xl/sharedStrings.xml']
  })
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/sharedStrings.xml')
})

it('lowercase entries a relationship names with capitals are renamed', async () => {
  const bytes = await blankWith((parts) =>
    replaceIn(
      parts,
      'xl/_rels/workbook.xml.rels',
      'Target="worksheets/sheet1.xml"',
      'Target="worksheets/Sheet1.xml"',
    ),
  )
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/worksheets/Sheet1.xml')
})

it('an entry its relationship names with standard capitals is renamed to them', async () => {
  // `calcChain` is a standard spelling, yet this entry is `xl/calcchain.xml`
  const bytes = await blankWith((parts) => {
    parts['xl/calcchain.xml'] = parts['xl/worksheets/sheet1.xml']!
    delete parts['xl/worksheets/sheet1.xml']
    replaceIn(
      parts,
      'xl/_rels/workbook.xml.rels',
      'Target="worksheets/sheet1.xml"',
      'Target="calcChain.xml"',
    )
  })
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/calcChain.xml')
})

it('an entry a deeper relationship names with other capitals is renamed', async () => {
  const bytes = await blankWith((parts) => {
    parts['xl/drawings/drawing1.xml'] = new TextEncoder().encode('<xdr:wsDr/>')
    parts['xl/worksheets/_rels/sheet1.xml.rels'] = new TextEncoder().encode(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/Drawing1.xml"/></Relationships>',
    )
  })
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/drawings/Drawing1.xml')
})

it('a vendor relationship type never claims a fixed part name', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      parts['xl/Styles.xml'] = new TextEncoder().encode('<vendor/>')
      delete parts['xl/styles.xml']
      const rels = text(parts['xl/_rels/workbook.xml.rels'])
      parts['xl/_rels/workbook.xml.rels'] = new TextEncoder().encode(
        rels.replace(
          /<Relationship\b[^>]*\/styles"[^>]*\/>/,
          '<Relationship Id="rV" Type="https://vendor.example/relationships/styles" Target="Styles.xml"/>',
        ),
      )
    }),
  )
  expect(renames.size).toBe(0)
})

it('a relationship in a processing instruction or a comment names no part', async () => {
  const { renames } = await renamed(
    await blankWith((parts) => {
      // before the live relationship, so either would spell the part first
      const rels = text(parts['xl/_rels/workbook.xml.rels'])
      parts['xl/_rels/workbook.xml.rels'] = new TextEncoder().encode(
        rels.replace(
          /<Relationships\b[^>]*>/,
          (root) =>
            `${root}<?old <Relationship Id="rP" Type="t" Target="Worksheets/sheet1.xml"/> ?>` +
            '<!-- <Relationship Id="rC" Type="t" Target="WORKSHEETS/sheet1.xml"/> -->',
        ),
      )
    }),
  )
  expect(renames.size).toBe(0)
})

it('a relationship part spelled in other capitals than its part loads the exact pass', async () => {
  const bytes = await blankWith((parts) => {
    parts['xl/worksheets/_rels/Sheet1.xml.rels'] = new TextEncoder().encode(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.com/" TargetMode="External"/>' +
        '</Relationships>',
    )
  })
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/worksheets/_rels/sheet1.xml.rels')
})

it('a relationship part with its extension in capitals is renamed', async () => {
  const bytes = await blankWith((parts) => {
    parts['xl/worksheets/_rels/sheet1.xml.RELS'] = new TextEncoder().encode(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    )
  })
  const { out } = await fixed(bytes)
  expect(Object.keys(unzipSync(out!))).toContain('xl/worksheets/_rels/sheet1.xml.rels')
})

it('an oversized relationship part never stops the open', async () => {
  const big = 'customXml/_rels/item1.xml.rels'
  const bytes = await blankWith((parts) => {
    parts['customXml/item1.xml'] = new TextEncoder().encode('<vendor/>')
    parts[big] = new TextEncoder().encode(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>',
    )
  })
  const entries = unzipSync(bytes)
  // its central directory entry declares 65 MiB, over the engine's 64 MiB entry limit
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let at = bytes.length - 22; at >= 0; at--) {
    if (view.getUint32(at, true) !== 0x06054b50) continue
    let offset = view.getUint32(at + 16, true)
    for (let index = view.getUint16(at + 10, true); index > 0; index--) {
      const length = view.getUint16(offset + 28, true)
      const name = text(bytes.subarray(offset + 46, offset + 46 + length))
      if (name === big) view.setUint32(offset + 24, 65 * 1024 * 1024, true)
      offset += 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true)
    }
    break
  }
  const out = await partCaseFixed(bytes, async (_bytes, names) => {
    if (names.includes(big)) throw new Error('entry over the size limit')
    return names.map((name) => ({ name, bytes: entries[name]! }))
  })
  expect(out).toBeNull()
})

it('a workbook part in UTF-16 is written as UTF-8 before the open, under its standard name', async () => {
  const bytes = await blankWith((parts) => {
    const source = text(parts['xl/workbook.xml']).replace(/encoding="[^"]*"/, 'encoding="UTF-16"')
    parts['xl/WorkBook.xml'] = new Uint8Array(Buffer.from('\ufeff' + source, 'utf16le'))
    delete parts['xl/workbook.xml']
  })
  const call = (command: string, archive: Uint8Array, given: unknown) => {
    const parts = unzipSync(archive)
    if (command === 'readEntries')
      return (given as string[]).map((name) => ({ name, bytes: parts[name]! }))
    const { replacements } = given as {
      replacements: { name: string; bytes: Uint8Array<ArrayBuffer> }[]
    }
    for (const part of replacements) parts[part.name] = part.bytes
    return zipSync(parts)
  }
  const context = { call, progress: () => {} } as never
  const out = await sheetsTasks.partCase(context, bytes)
  expect(text(unzipSync(out!)['xl/workbook.xml'])).toMatch(/^<\?xml [^>]*encoding="UTF-8"/)
  expect(await sheetsTasks.partCase(context, out!)).toBeNull()
})
