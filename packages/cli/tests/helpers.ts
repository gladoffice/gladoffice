// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterAll } from 'vitest'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { runCli, type RunOptions } from '../src/cli'

interface CapturedRun {
  code: number
  stdout: string
  stderr: string
  json: () => any
}

export async function run(argv: string[], opts: Omit<RunOptions, 'io'> = {}): Promise<CapturedRun> {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(argv, {
    ...opts,
    io: { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
  })
  return {
    code,
    stdout: out.join('\n'),
    stderr: err.join('\n'),
    // a long export's progress lines come first; the envelope is the last line
    json: () => JSON.parse(out.filter((l) => !l.startsWith('{"event":')).join('\n')),
  }
}

const tempDirs: string[] = []
// each test file loads its own copy of this module, so the folders go with that file's tests
afterAll(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after the calling file's tests */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-test-'))
  tempDirs.push(dir)
  return dir
}

/**
 * a `.glad` file as its document (docs/spec/editors/design.md, The .glad file), untyped as
 * `JSON.parse` is, so a test can edit it freely
 */
export const readGladFile = (path: string): Promise<any> =>
  readGlad(new Uint8Array(readFileSync(path)))

/** a document (a JSON source in the test) written as a `.glad` package */
export async function writeGladFile(path: string, doc: unknown): Promise<string> {
  writeFileSync(path, await writeGlad(doc as ArtboardDocument))
  return path
}

/** A valid PDF with real Helvetica text, one page per entry; enough for page counting, text reading and conversion. */
export function writeMinimalPdf(
  path: string,
  text: string | string[] = 'Hello gladoffice',
  info: { title?: string; author?: string } = {},
): string {
  const texts = Array.isArray(text) ? text : [text]
  const kids = texts.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${texts.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  texts.forEach((t, i) => {
    const content = `BT /F1 24 Tf 72 700 Td (${t}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
  })
  const entries = Object.entries(info).map(
    ([k, v]) => `/${k[0]!.toUpperCase()}${k.slice(1)} (${v})`,
  )
  if (entries.length) objects.push(`<< ${entries.join(' ')} >>`)
  const infoRef = entries.length ? ` /Info ${objects.length} 0 R` : ''
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xref}\n%%EOF\n`
  writeFileSync(path, body, 'latin1')
  return path
}

/** A two-sheet workbook built with `create --type xlsx`, so no generated fixture is needed. */
export async function makeWorkbook(dir: string, name = 'book.xlsx'): Promise<string> {
  const table = join(dir, `${name}.json`)
  writeFileSync(
    table,
    JSON.stringify({
      sheets: [
        {
          name: 'Sales',
          rows: [
            ['item', 'qty'],
            ['Apple', 3],
            ['Pear', 5],
            ['total', '=SUM(B2:B3)'],
          ],
        },
        { name: 'Notes', rows: [['note'], ['hello']] },
      ],
    }),
  )
  const out = join(dir, name)
  const r = await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
  if (r.code !== 0) throw new Error(`create xlsx failed: ${r.stderr}`)
  return out
}

/** a GLB holding only its JSON: one mesh whose box is -1..1 */
export function tinyGlb(): string {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }],
  })
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + text.length, 8)
  head.writeUInt32LE(text.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  return `data:model/gltf-binary;base64,${Buffer.concat([head, text]).toString('base64')}`
}

/** the business deck of pptx-engine's fixtures (5 slides, a picture) */
export const BUSINESS_DECK = join(
  __dirname,
  '../../pptx-engine/tests/fixtures/01_standard_business.pptx',
)

/** the main part's content type of each PowerPoint form the Slides editor opens */
const DECK_TYPES = {
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
  pptm: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml',
  ppsx: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml',
  potx: 'application/vnd.openxmlformats-officedocument.presentationml.template.main+xml',
} as const

/** The fixture's main content type and the macro-enabled type to give it. */
const MACRO_TYPES = {
  docm: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    'application/vnd.ms-word.document.macroEnabled.main+xml',
  ],
  dotm: [
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    'application/vnd.ms-word.template.macroEnabledTemplate.main+xml',
  ],
  xltm: [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    'application/vnd.ms-excel.template.macroEnabled.main+xml',
  ],
  pptm: [DECK_TYPES.pptx, DECK_TYPES.pptm],
  ppsm: [DECK_TYPES.pptx, 'application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml'],
  potm: [DECK_TYPES.pptx, 'application/vnd.ms-powerpoint.template.macroEnabled.main+xml'],
} as const

/**
 * An Office fixture as the macro-enabled file Office writes (docs/spec/conversions.md, 11): the
 * main part's macro-enabled content type and a VBA project (a dummy `vbaProject.bin`, never
 * run) with its relationship, saved as `<dir>/<name>.<ext>`.
 */
export function withMacros(
  source: string,
  ext: keyof typeof MACRO_TYPES,
  dir: string,
  name = 'macros',
): string {
  const zip = unzipSync(new Uint8Array(readFileSync(source)))
  const [plain, macro] = MACRO_TYPES[ext]
  const types = strFromU8(zip['[Content_Types].xml']!)
  if (!types.includes(plain)) throw new Error(`${source} has no ${plain} main part`)
  const main =
    /Type="[^"]*\/officeDocument"[^>]*Target="\/?([^"]+)"|Target="\/?([^"]+)"[^>]*Type="[^"]*\/officeDocument"/.exec(
      strFromU8(zip['_rels/.rels']!),
    )!
  const part = main[1] ?? main[2]!
  const folder = part.slice(0, part.lastIndexOf('/') + 1)
  // the project's content type: a Default for .bin, or an Override where .bin has one already
  // (a deck's printer settings), as Office writes it
  const vbaType = 'ContentType="application/vnd.ms-office.vbaProject"'
  zip['[Content_Types].xml'] = strToU8(
    types
      .replace(plain, macro)
      .replace(
        '</Types>',
        /<Default Extension="bin"/i.test(types)
          ? `<Override PartName="/${folder}vbaProject.bin" ${vbaType}/></Types>`
          : `<Default Extension="bin" ${vbaType}/></Types>`,
      ),
  )
  const relsName = `${folder}_rels/${part.slice(folder.length)}.rels`
  zip[relsName] = strToU8(
    strFromU8(zip[relsName]!).replace(
      '</Relationships>',
      '<Relationship Id="rIdVba1" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>',
    ),
  )
  zip[`${folder}vbaProject.bin`] = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 7, 7, 7])
  const path = join(dir, `${name}.${ext}`)
  writeFileSync(path, zipSync(zip))
  return path
}

export function deckAs(ext: keyof typeof DECK_TYPES, dir: string, name = 'deck'): string {
  const zip = unzipSync(new Uint8Array(readFileSync(BUSINESS_DECK)))
  const types = strFromU8(zip['[Content_Types].xml']!)
  if (!types.includes(DECK_TYPES.pptx)) throw new Error('the business deck has no pptx main part')
  zip['[Content_Types].xml'] = strToU8(types.replace(DECK_TYPES.pptx, DECK_TYPES[ext]))
  const path = join(dir, `${name}.${ext}`)
  writeFileSync(path, zipSync(zip))
  return path
}

/** a font collection (.ttc) of `sfnt` twice: a 20-byte header, both faces at one directory */
export function fontCollection(sfnt: Uint8Array): Uint8Array {
  const ttc = new Uint8Array(20 + sfnt.length)
  const view = new DataView(ttc.buffer)
  ttc.set(strToU8('ttcf'))
  view.setUint32(4, 0x00010000)
  view.setUint32(8, 2)
  view.setUint32(12, 20)
  view.setUint32(16, 20)
  ttc.set(sfnt, 20)
  // the tables' offsets move by the header
  const tables = view.getUint16(24)
  for (let i = 0; i < tables; i++)
    view.setUint32(32 + 16 * i + 8, view.getUint32(32 + 16 * i + 8) + 20)
  return ttc
}

/** `sfnt` as a WOFF 1.0 file with every table stored as it is (WOFF allows it uncompressed) */
export function storedWoff(sfnt: Uint8Array): Uint8Array {
  const source = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength)
  const count = source.getUint16(4)
  const pad = (n: number) => (n + 3) & ~3
  const tables = Array.from({ length: count }, (_, i) => ({
    record: 12 + 16 * i,
    offset: source.getUint32(12 + 16 * i + 8),
    length: source.getUint32(12 + 16 * i + 12),
  }))
  const size = 44 + 20 * count + tables.reduce((n, t) => n + pad(t.length), 0)
  const woff = new Uint8Array(size)
  const view = new DataView(woff.buffer)
  woff.set(strToU8('wOFF'))
  view.setUint32(4, source.getUint32(0))
  view.setUint32(8, size)
  view.setUint16(12, count)
  view.setUint32(16, 12 + 16 * count + tables.reduce((n, t) => n + pad(t.length), 0))
  let at = 44 + 20 * count
  tables.forEach((t, i) => {
    const entry = 44 + 20 * i
    woff.set(sfnt.subarray(t.record, t.record + 4), entry)
    view.setUint32(entry + 4, at)
    view.setUint32(entry + 8, t.length)
    view.setUint32(entry + 12, t.length)
    view.setUint32(entry + 16, source.getUint32(t.record + 4))
    woff.set(sfnt.subarray(t.offset, t.offset + t.length), at)
    at += pad(t.length)
  })
  return woff
}
