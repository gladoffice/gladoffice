// SPDX-License-Identifier: Apache-2.0
/**
 * The public `.glad` format description (docs/format/glad.md) is read by the real reader:
 * its examples are packaged as the page says and opened with `readGlad`, and its tables are
 * compared with the code, so the page cannot drift from it.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import Ajv2020 from 'ajv/dist/2020'
import { unzipSync, zipSync, type Zippable } from 'fflate'
import { checkDesign } from '@gladoffice/artboard/agent/validate'
import { GLADOFFICE_MIME } from '@gladoffice/artboard/export/formats'
import { GLAD_DEFAULTS } from '@gladoffice/artboard/export/glad-defaults'
import { DOC_FIELDS, ELEMENT_FIELDS, PAGE_FIELDS } from '@gladoffice/artboard/export/glad-fields'
import { readGlad, writeGlad } from '@gladoffice/artboard/export/glad-package'
import {
  GLAD_DOC_KINDS,
  GLAD_ELEMENT_TYPES,
  GLAD_SCHEMA_VERSION,
  gladSchema,
} from '@gladoffice/artboard/export/glad-schema'
import type { ArtboardDocument } from '@gladoffice/artboard/types'

const page = readFileSync(new URL('../../../docs/format/glad.md', import.meta.url), 'utf8')
const fenced = (lang: string) =>
  [...page.matchAll(new RegExp('```' + lang + '\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]!)
/** the body of the `##`/`###` section under `heading`, up to the next heading */
const section = (heading: string) => page.split(`${heading}\n`)[1]!.split(/\n#{2,3} /)[0]!
/** the cells of the rows of a section's first table, header and rule left out */
const rows = (heading: string) =>
  /(?:^|\n)(\|[^\n]*(?:\n\|[^\n]*)*)/
    .exec(section(heading))![1]!
    .split('\n')
    .filter((line) => !line.startsWith('| --'))
    .slice(1)
    .map((line) =>
      line
        .slice(2, -2)
        .split(' | ')
        .map((cell) => cell.trim()),
    )
const code = (cell: string) => /^`(.*)`$/.exec(cell)?.[1] ?? cell

const bytes = (text: string) => new TextEncoder().encode(text)
const [minimal, worked] = fenced('json') as [string, string]
const picture = bytes(fenced('svg')[0]!)
const pictureName = /`(media\/[0-9a-f]{16}\.svg)`/.exec(section('## A worked example'))![1]!

/** a package as the page lays it out: stored mimetype and kind, deflated document */
function packageOf(json: string, media: Record<string, Uint8Array> = {}): Uint8Array {
  const kind = (JSON.parse(json) as { kind?: string }).kind
  const files: Zippable = { mimetype: [bytes(GLADOFFICE_MIME), { level: 0 }] }
  if (kind) files.kind = [bytes(kind), { level: 0 }]
  files['document.json'] = [bytes(json), { level: 6 }]
  for (const [name, data] of Object.entries(media)) files[name] = [data, { level: 6 }]
  return zipSync(files)
}

/** each entry's name and compression method, from the local headers */
function entries(zip: Uint8Array): [name: string, method: number][] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const out: [string, number][] = []
  for (let at = 0; view.getUint32(at, true) === 0x04034b50;) {
    const size = view.getUint32(at + 18, true)
    const nameLength = view.getUint16(at + 26, true)
    const extra = view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(zip.subarray(at + 30, at + 30 + nameLength))
    out.push([name, view.getUint16(at + 8, true)])
    at += 30 + nameLength + extra + size
  }
  return out
}

describe('docs/format/glad.md', () => {
  it('the minimal example opens as a package and passes the JSON Schema', async () => {
    const doc = await readGlad(packageOf(minimal))
    expect(doc.pages[0]!.elements[0]).toMatchObject({ text: 'Hello', fontFamily: 'Inter' })
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
    expect(validate(JSON.parse(minimal))).toBe(true)
  })

  it('the worked example opens with its picture from media and passes the checks', async () => {
    expect(pictureName).toBe(
      `media/${createHash('sha256').update(picture).digest('hex').slice(0, 16)}.svg`,
    )
    const doc = await readGlad(packageOf(worked, { [pictureName]: picture }))
    const bread = doc.pages[0]!.elements.find((e) => e.id === 'bread') as { src: string }
    expect(bread.src).toBe(`data:image/svg+xml;base64,${Buffer.from(picture).toString('base64')}`)
    expect(doc.kind).toBe('video')
    expect(doc.captions?.cues).toHaveLength(2)
    const validate = new Ajv2020({ strict: true, allowUnionTypes: true }).compile(gladSchema())
    expect(validate(JSON.parse(worked)), JSON.stringify(validate.errors)).toBe(true)
    expect(checkDesign(doc).errors).toEqual([])
  })

  it('GladOffice writes the worked example back as the same package', async () => {
    const doc = await readGlad(packageOf(worked, { [pictureName]: picture }))
    const zip = await writeGlad(doc)
    expect(entries(zip)).toEqual([
      ['mimetype', 0],
      ['kind', 0],
      ['document.json', 8],
      [pictureName, 8],
    ])
    const files = unzipSync(zip)
    expect(new TextDecoder().decode(files.kind)).toBe('video')
    expect(files[pictureName]).toEqual(picture)
    // the page shows document.json exactly as GladOffice lays it out (Layout)
    expect(new TextDecoder().decode(files['document.json'])).toBe(worked)
  })

  it('the defaults table is GLAD_DEFAULTS', () => {
    const table: Record<string, Record<string, unknown>> = {}
    for (const [group, field, value] of rows('### Defaults'))
      (table[code(group!)] ??= {})[code(field!)] = JSON.parse(code(value!))
    expect(table).toEqual(GLAD_DEFAULTS)
  })

  it('the media table is what the writer stores and deflates', async () => {
    const media = rows('## Media')
    expect(media.length).toBeGreaterThanOrEqual(15)
    for (const [ext, type, how] of media) {
      const url = `data:${code(type!)};base64,${Buffer.from('format docs').toString('base64')}`
      const doc = {
        schema: GLAD_SCHEMA_VERSION,
        id: 'm',
        name: 'm',
        width: 10,
        height: 10,
        pages: [{ id: 'p', background: '#ffffff', elements: [] }],
        createdAt: 1,
        updatedAt: 1,
        extra: url,
      } as unknown as ArtboardDocument
      const written = entries(await writeGlad(doc)).filter(([name]) => name.startsWith('media/'))
      expect(written, ext).toEqual([
        [
          expect.stringMatching(new RegExp(`^media/[0-9a-f]{16}\\.${code(ext!)}$`)),
          how === 'stored' ? 0 : 8,
        ],
      ])
    }
  })

  it('a field the format does not define is refused with its path, extensions kept', async () => {
    const doc = JSON.parse(minimal)
    doc.pages[0].elements[0].note = 'x'
    await expect(readGlad(packageOf(JSON.stringify(doc)))).rejects.toThrow(
      'unknown field pages[0].elements[0].note; another tool\'s data belongs in "extensions"',
    )
    delete doc.pages[0].elements[0].note
    doc.pages[0].elements[0].extensions = { 'com.example': { note: 'x' } }
    const read = await readGlad(packageOf(JSON.stringify(doc)))
    expect(read.pages[0]!.elements[0]).toMatchObject({
      extensions: { 'com.example': { note: 'x' } },
    })
  })

  it('the field tables are the generated field lists', () => {
    /** the field names of a table's first column, sorted */
    const fields = (heading: string) =>
      rows(heading)
        .flatMap(([cell]) => cell!.match(/`[A-Za-z0-9]+`/g)!.map(code))
        .sort()
    expect(fields('### The document')).toEqual([...DOC_FIELDS].sort())
    expect(fields('### Pages')).toEqual([...PAGE_FIELDS].sort())
    const lists = Object.values(ELEMENT_FIELDS)
    const shared = lists[0]!.filter((field) => lists.every((list) => list.includes(field)))
    expect(fields('### Elements')).toEqual([...shared].sort())
  })

  it('names the media type, schema, element types and kinds the code uses', () => {
    expect(page).toContain(`| Media type      | \`${GLADOFFICE_MIME}\``)
    expect(page).toContain(`"schema": ${GLAD_SCHEMA_VERSION}`)
    const types = rows('### Elements').find(([field]) => field === '`type`')![2]!
    expect(
      types
        .match(/`[a-z0-9]+`/g)!
        .map(code)
        .sort(),
    ).toEqual([...GLAD_ELEMENT_TYPES].sort())
    expect(
      rows('### Kinds')
        .map(([kind]) => /`([a-z]+)`/.exec(kind!)![1])
        .sort(),
    ).toEqual([...GLAD_DOC_KINDS].sort())
  })
})
