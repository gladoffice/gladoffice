// SPDX-License-Identifier: Apache-2.0
// `inspect` and `clean` (docs/spec/office-hidden-data.md, Acceptance).
import { copyFileSync, readFileSync, renameSync, writeFileSync, openSync, readSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { PACKAGE_LIMITS } from '../src/limits'
import { readCentralDirectory } from '@gladoffice/zip-gate'
import { run, tempDir } from './helpers'

const FIXTURES = join(__dirname, '../../ooxml-repair/tests/fixtures')
const copy = (name: string) => {
  const path = join(tempDir(), name)
  copyFileSync(join(FIXTURES, name), path)
  return path
}
const ids = async (path: string) =>
  (await run(['inspect', path, '--json'])).json().detail.categories.map((c: { id: string }) => c.id)

describe('gladoffice inspect and clean', () => {
  it('inspect reports the categories as JSON', async () => {
    const path = copy('hidden-data.xlsx')
    const r = await run(['inspect', path, '--json'])
    expect(r.code).toBe(0)
    const { categories } = r.json().detail
    expect(categories.map((c: { id: string }) => c.id)).toEqual([
      'properties',
      'comments',
      'hidden-sheets',
      'hidden-rows-columns',
      'custom-xml',
      'picture-metadata',
      'external-links',
    ])
    expect(categories[0]).toMatchObject({ id: 'properties', default: true })
    expect(categories[2]).toMatchObject({ count: 2, items: ['Hidden', 'Deep'], default: false })
    const human = await run(['inspect', path])
    expect(human.stdout).toContain('hidden-sheets (2)')
  })

  it.each([
    ['hidden-data.docx', 'docs', ['revisions', 'comments', 'hidden-text']],
    ['hidden-data.xlsx', 'sheet', ['hidden-sheets', 'comments']],
    ['hidden-data.pptx', 'slides', ['hidden-slides', 'notes']],
  ])(
    'clean writes a file without the chosen categories that reopens (%s)',
    async (name, domain, remove) => {
      const path = copy(name)
      const out = join(tempDir(), `clean-${name}`)
      const before = await ids(path)
      const r = await run([
        'clean',
        path,
        '--remove',
        [...remove, 'defaults'].join(','),
        '--out',
        out,
        '--json',
      ])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      expect(r.json().detail.removed).toEqual(
        before.filter((c: string) =>
          [...remove, 'properties', 'personal-info', 'picture-metadata'].includes(c),
        ),
      )
      const after = await ids(out)
      for (const c of [...remove, 'properties', 'picture-metadata']) expect(after).not.toContain(c)
      expect(after.length).toBeGreaterThan(0)
      // the source is untouched; the result reopens in the engines
      expect(await ids(path)).toEqual(before)
      const read = await run([domain, 'read', out, '--json'])
      expect(read.code, read.stdout + read.stderr).toBe(0)
    },
    60000,
  )

  it('clean edits in place and reports what was not there', async () => {
    const path = copy('hidden-data.docx')
    const r = await run(['clean', path, '--remove', 'macros,comments', '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ removed: ['comments'], not_found: ['macros'] })
    expect(await ids(path)).not.toContain('comments')
    const docm = copy('hidden-data.docm')
    await run(['clean', docm, '--remove', 'all'])
    expect(await ids(docm)).toEqual([])
    expect(readFileSync(docm).length).toBeGreaterThan(0)
  })

  it.each([
    ['docx', 'docs', { op: 'insert_content', afterBlockIndex: 0, html: '<p>New</p>' }],
    ['xlsx', 'sheet', { op: 'setCell', sheet: 'Visible', address: 'F9', value: 1 }],
    ['pptx', 'slides', { op: 'setNotes', target: { slide: 0 }, text: 'New' }],
  ])(
    'an edit leaves nothing of the content as last saved (%s)',
    async (ext, domain, op) => {
      const path = copy(`old-content.${ext}`)
      const ops = `${path}.ops.json`
      writeFileSync(ops, JSON.stringify([op]))
      const r = await run([domain, 'apply', path, '--ops', ops, '--json'])
      expect(r.code, r.stdout + r.stderr).toBe(0)
      const parts = Object.entries(unzipSync(readFileSync(path)))
      for (const old of ['OLD-', 'absPath'])
        expect(
          parts.filter(([, b]) => Buffer.from(b).includes(old)).map(([name]) => name),
          old,
        ).toEqual([])
    },
    60000,
  )

  it("inspect names a workbook's folder path and clean removes it", async () => {
    const path = copy('old-content.xlsx')
    const found = (await run(['inspect', path, '--json'])).json().detail.categories
    expect(found.find((c: { id: string }) => c.id === 'personal-info').items).toEqual([
      'C:\\Users\\jane.doe\\Clients\\Smith v Jones\\',
    ])
    expect((await run(['clean', path, '--remove', 'personal-info'])).code).toBe(0)
    expect(strFromU8(unzipSync(readFileSync(path))['xl/workbook.xml']!)).not.toContain('jane.doe')
  })

  it('clean refuses an unknown category', async () => {
    const path = copy('hidden-data.pptx')
    const before = readFileSync(path)
    const r = await run(['clean', path, '--remove', 'comments,secrets', '--json'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'invalid_argument' })
    expect(JSON.stringify(r.json())).toContain('hidden-slides')
    expect(readFileSync(path).equals(before)).toBe(true)
    expect((await run(['clean', path, '--json'])).code).toBe(1)
  })

  it('clean refuses a --remove list that names no category', async () => {
    const path = copy('hidden-data.pptx')
    const before = readFileSync(path)
    for (const remove of [',', ' , ']) {
      const r = await run(['clean', path, '--remove', remove, '--json'])
      expect(r.json(), remove).toMatchObject({ code: 'invalid_argument' })
    }
    expect(readFileSync(path).equals(before)).toBe(true)
  })

  it("inspect names a TIFF picture's XMP and clean blanks it", async () => {
    // a little-endian TIFF whose one directory entry is an XMP packet (tag 700) after it
    const xmp = strToU8('<x:xmpmeta>Jane Doe</x:xmpmeta>')
    const tiff = new Uint8Array(26 + xmp.length)
    const view = new DataView(tiff.buffer)
    tiff.set(strToU8('II'))
    view.setUint16(2, 42, true)
    view.setUint32(4, 8, true)
    view.setUint16(8, 1, true)
    view.setUint16(10, 700, true)
    view.setUint16(12, 1, true)
    view.setUint32(14, xmp.length, true)
    view.setUint32(18, 26, true)
    tiff.set(xmp, 26)
    const path = copy('hidden-data.docx')
    writeFileSync(path, zipSync({ ...unzipSync(readFileSync(path)), 'word/media/scan.tif': tiff }))
    const found = (await run(['inspect', path, '--json'])).json().detail.categories
    expect(found.find((c: { id: string }) => c.id === 'picture-metadata').items).toContain(
      'word/media/scan.tif: XMP',
    )
    expect((await run(['clean', path, '--remove', 'picture-metadata'])).code).toBe(0)
    const after = unzipSync(readFileSync(path))['word/media/scan.tif']!
    expect(after.length).toBe(tiff.length)
    expect(strFromU8(after, true)).not.toContain('Jane Doe')
  })
})

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, openSync: vi.fn(fs.openSync), readSync: vi.fn(fs.readSync) }
})

it('inspects the workbook through one open handle and one payload pass', async () => {
  const path = copy('hidden-data.xlsx')
  const original = readFileSync(path)
  const entries = readCentralDirectory(original).filter((entry) => !entry.directory)
  const real = await vi.importActual<typeof import('node:fs')>('node:fs')
  let opens = 0
  let fd = -1
  const swap = vi.mocked(openSync).mockImplementation((name, flags, mode) => {
    const handle = real.openSync(name, flags, mode)
    if (name === path && ++opens === 1) {
      fd = handle
      renameSync(path, path + '.old')
      writeFileSync(path, 'replacement')
    }
    return handle
  })
  vi.mocked(readSync).mockClear()
  try {
    expect(await ids(path)).toContain('hidden-sheets')
    expect(opens).toBe(1)
    const reads: readonly unknown[][] = vi.mocked(readSync).mock.calls
    for (const entry of entries.filter((e) => e.csize > 0)) {
      const starts = reads.filter(([file, , , , at]) => file === fd && at === entry.dataStart)
      expect(starts, entry.name).toHaveLength(1)
    }
  } finally {
    swap.mockImplementation(real.openSync)
  }
})

it('enforces the workbook budget on the input passed to inspect', async () => {
  const path = copy('hidden-data.xlsx')
  const limit = PACKAGE_LIMITS.xlsx.maxTotalBytes
  PACKAGE_LIMITS.xlsx.maxTotalBytes = 1
  try {
    expect((await run(['inspect', path, '--json'])).json().code).toBe('resource_limit')
  } finally {
    PACKAGE_LIMITS.xlsx.maxTotalBytes = limit
  }
})

it('checks the Office family of the inspection input', async () => {
  const path = copy('hidden-data.xlsx')
  copyFileSync(join(FIXTURES, 'hidden-data.pptx'), path)
  expect((await run(['inspect', path, '--json'])).json()).toMatchObject({
    code: 'invalid_file',
    detail: { found: 'pptx', expected: 'xlsx' },
  })
})

it('clean inspects and writes one workbook snapshot', async () => {
  const path = copy('hidden-data.xlsx')
  const out = join(tempDir(), 'clean.xlsx')
  const earlier = await run(['clean', path, '--remove', 'hidden-sheets', '--json'])
  expect(earlier.code).toBe(0)
  expect(earlier.json().summary).toContain('#REF!')
  const before = readFileSync(path)
  const last = readCentralDirectory(before)
    .filter((entry) => !entry.directory)
    .at(-1)!
  const real = await vi.importActual<typeof import('node:fs')>('node:fs')
  let updated = false
  let inputFd = -1
  let reads = 0
  const opened = vi.mocked(openSync).mockImplementation((name, flags, mode) => {
    const fd = real.openSync(name, flags, mode)
    if (name === path) inputFd = fd
    return fd
  })
  const read = vi.mocked(readSync).mockImplementation((...args: Parameters<typeof readSync>) => {
    const n = real.readSync(...args)
    const [, , , length, offset] = args as unknown as [number, Buffer, number, number, number]
    if (args[0] !== inputFd) return n
    if (
      !updated &&
      ((++reads === 1 && offset === 0 && n === before.length) ||
        (offset >= last.dataStart && offset + length === last.dataStart + last.csize))
    ) {
      updated = true
      copyFileSync(join(FIXTURES, 'hidden-data.xlsx'), path)
    }
    return n
  })
  try {
    const r = await run(['clean', path, '--out', out, '--remove', 'hidden-sheets', '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(updated).toBe(true)
    expect(r.json().detail).toMatchObject({ not_found: ['hidden-sheets'] })
    expect(await ids(path)).toContain('hidden-sheets')
    expect(await ids(out)).not.toContain('hidden-sheets')
  } finally {
    opened.mockImplementation(real.openSync)
    read.mockImplementation(real.readSync)
  }
})

it('sheet read and exports distinguish absent rows from visible empty rows under zeroHeight', async () => {
  const path = copy('hidden-data.xlsx')
  const files = unzipSync(readFileSync(path))
  const part = 'xl/worksheets/sheet1.xml'
  files[part] = strToU8(
    strFromU8(files[part]!).replace(
      /<dimension.*?<\/sheetData>/,
      '<dimension ref="A1:A6"/><sheetFormatPr defaultRowHeight="15" zeroHeight="1"/><sheetData>' +
        '<row r="1"><c r="A1"><v>11</v></c></row><row r="3" hidden="1"><c r="A3"><v>33</v></c></row>' +
        '<row r="4"/><row r="6"><c r="A6"><v>66</v></c></row></sheetData>',
    ),
  )
  writeFileSync(path, zipSync(files))
  const read = (await run(['sheet', 'read', path, '--json'])).json().detail
  expect(read.rows).toEqual([[11], [null], [33], [null], [null], [66]])
  expect(read.features.hiddenRows).toBe(3)
  const slice = await run(['sheet', 'read', path, '--range', 'A4:A8', '--max-rows', '4', '--json'])
  expect(slice.json().detail.features.hiddenRows).toBe(2)
  const categories = (await run(['inspect', path, '--json'])).json().detail.categories
  expect(categories).toContainEqual(
    expect.objectContaining({ id: 'hidden-rows-columns', items: ['Visible!A3'] }),
  )
  for (const to of ['csv', 'html']) {
    const out = path + '.' + to
    const converted = await run(['convert', path, '--to', to, '--out', out])
    expect(converted.code, converted.stdout).toBe(0)
    const text = readFileSync(out, 'utf8')
    if (to === 'csv') expect(text).toContain('11\r\n\r\n33\r\n\r\n\r\n66')
    else
      expect(text).toContain(
        '<table><tr><td>11</td></tr><tr><td></td></tr><tr><td>66</td></tr></table>',
      )
  }
}, 60_000)

const sheetPart = 'xl/worksheets/sheet1.xml'
it('an unrelated edit keeps the linked cell value through clean', async () => {
  const path = copy('hidden-data.xlsx')
  const cells = join(tempDir(), 'cells.json')
  writeFileSync(cells, JSON.stringify([{ cell: 'A1', value: 'Title' }]))
  expect((await run(['sheet', 'apply', path, '--cells', cells])).code).toBe(0)
  const saved = () => strFromU8(unzipSync(readFileSync(path))[sheetPart]!)
  expect(saved()).toContain('<f>[1]Data!A1</f><v>7</v>')
  expect((await run(['clean', path, '--remove', 'external-links'])).code).toBe(0)
  expect(saved()).toContain('<c r="C1"><v>7</v>')
})
it('a formula that reads another workbook and this one loses its old result', async () => {
  const path = copy('hidden-data.xlsx')
  const parts = unzipSync(readFileSync(path))
  parts[sheetPart] = strToU8(
    strFromU8(parts[sheetPart]!).replace('<f>[1]Data!A1</f>', '<f>SUM([1]Data!A1:B2)*A1</f>'),
  )
  writeFileSync(path, zipSync(parts))
  const cells = join(tempDir(), 'cells.json')
  writeFileSync(cells, JSON.stringify([{ cell: 'A1', value: 3 }]))
  expect((await run(['sheet', 'apply', path, '--cells', cells])).code).toBe(0)
  const xml = strFromU8(unzipSync(readFileSync(path))[sheetPart]!)
  expect(xml).toContain('<f>SUM([1]Data!A1:B2)*A1</f></c>')
})
it('clean recovers a plain reference and names cells without a saved value', async () => {
  const path = copy('hidden-data.xlsx')
  const parts = unzipSync(readFileSync(path))
  parts[sheetPart] = strToU8(
    strFromU8(parts[sheetPart]!)
      .replace('<f>[1]Data!A1</f><v>7</v>', `<f t="shared" si="1" ref="C1:D1">'[1]Data'!A$1</f>`)
      .replace('<v>5</v>', '<f t="shared" si="1"/>'),
  )
  writeFileSync(path, zipSync(parts))
  const r = await run(['clean', path, '--remove', 'external-links', '--json'])
  expect(r.json().summary).toContain('Visible!D1')
  expect(strFromU8(unzipSync(readFileSync(path))[sheetPart]!)).toContain('<c r="C1"><v>7</v>')
})

it('clean names PivotTables that cache cleared cells', async () => {
  const path = copy('hidden-data.xlsx')
  const parts = unzipSync(readFileSync(path))
  const rels = 'xl/worksheets/_rels/sheet1.xml.rels'
  for (const [i, ref] of ['A1:A3', 'D1:D2', 'B1:B2', '$A:$D'].entries()) {
    const link = (type: string) =>
      `<Relationship Id="pivot${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="../${type}${i}.xml"/>`
    parts[rels] = strToU8(
      strFromU8(parts[rels]!).replace('</Relationships>', link('pivotTable') + '</Relationships>'),
    )
    parts[`xl/pivotTable${i}.xml`] = strToU8(`<pivotTableDefinition name="Report${i}"/>`)
    parts[`xl/_rels/pivotTable${i}.xml.rels`] = strToU8(
      `<Relationships>${link('pivotCacheDefinition').replace('../', '')}</Relationships>`,
    )
    parts[`xl/pivotCacheDefinition${i}.xml`] = strToU8(
      `<pivotCacheDefinition><cacheSource><worksheetSource sheet="Visible" ref="${ref}"/></cacheSource></pivotCacheDefinition>`,
    )
  }
  writeFileSync(path, zipSync(parts))
  const r = await run(['clean', path, '--remove', 'hidden-rows-columns'])
  expect(r.code, r.stderr).toBe(0)
  expect(r.stdout).toContain('Report0')
  expect(r.stdout).toContain('Report1')
  expect(r.stdout).not.toContain('Report2')
  expect(r.stdout, 'whole columns').toContain('Report3')
})

it.each([
  ['hidden-data.docx', 'comments,personal-info,properties', /^(word|docProps)\/(?!_rels)/],
  ['hidden-data.pptx', 'comments,notes,properties', /^(ppt|docProps)\/(?!_rels)/],
])(
  'finds and removes what is in parts stored in other capitals (%s)',
  async (name, remove, odd) => {
    const path = copy(name)
    const plain = await ids(path)
    const stored = Object.entries(unzipSync(readFileSync(path)))
    writeFileSync(
      path,
      zipSync(
        Object.fromEntries(
          stored.map(([part, data]) => [
            odd.test(part) && part.endsWith('.xml')
              ? part.replace(/[^/]+$/, (file) => file.toUpperCase())
              : part,
            data,
          ]),
        ),
      ),
    )
    expect(await ids(path)).toEqual(plain)
    const r = await run(['clean', path, '--remove', remove, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(r.json().detail.not_found).toEqual([])
    expect(await ids(path)).toEqual(plain.filter((c: string) => !remove.split(',').includes(c)))
    const left = Object.keys(unzipSync(readFileSync(path))).join('\n')
    expect(left).not.toMatch(/comments|people|authors|notesSlides\//i)
  },
)
