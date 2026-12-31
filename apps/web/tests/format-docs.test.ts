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
  APP_FIELDS,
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
/** a section's JSON files: each fenced block after the line that names its file */
const jsonFiles = (heading: string): Record<string, string> =>
  Object.fromEntries(
    [...section(heading).matchAll(/`([a-z0-9/-]+\.json)`[^\n]*:\n\n```json\n([\s\S]*?)```/g)].map(
      (m) => [m[1]!, m[2]!],
    ),
  )
const minimal = jsonFiles('## A minimal file')
const worked = jsonFiles('## A worked example')
const picture = bytes(fenced('svg')[0]!)
const pictureName = /`(media\/[0-9a-f]{16}\.svg)`/.exec(section('## A worked example'))![1]!

/** a package as the page lays it out: stored mimetype and kind, then the files by name */
function packageOf(json: Record<string, string>, media: Record<string, Uint8Array> = {}) {
  const kind = (JSON.parse(json['document.json']!) as { kind?: string }).kind
  const files: Zippable = { mimetype: [bytes(GLADOFFICE_MIME), { level: 0 }] }
  if (kind) files.kind = [bytes(kind), { level: 0 }]
  const named = {
    ...Object.fromEntries(Object.entries(json).map(([n, t]) => [n, bytes(t)])),
    ...media,
  }
  for (const name of Object.keys(named).sort()) files[name] = [named[name]!, { level: 6 }]
  return zipSync(files)
}

/** the schema's check of a document.json and of a page file */
function schemaChecks() {
  const ajv = new Ajv2020({ strict: true, allowUnionTypes: true })
  ajv.addSchema(gladSchema('https://x/glad.json'))
  return {
    document: ajv.getSchema('https://x/glad.json')!,
    page: ajv.compile({ $ref: 'https://x/glad.json#/$defs/page' }),
  }
}

/** every JSON file of a section passes the schema */
function expectSchema(json: Record<string, string>) {
  const { document, page: pageFile } = schemaChecks()
  for (const [name, text] of Object.entries(json)) {
    const check = name === 'document.json' ? document : pageFile
    expect(check(JSON.parse(text)), `${name}: ${JSON.stringify(check.errors)}`).toBe(true)
  }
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
    expect(Object.keys(minimal)).toEqual(['document.json', 'pages/p1.json'])
    const doc = await readGlad(packageOf(minimal))
    expect(doc.pages[0]!.elements[0]).toMatchObject({ text: 'Hello', fontFamily: 'Inter' })
    expectSchema(minimal)
  })

  it('the worked example opens with its picture from media and passes the checks', async () => {
    expect(Object.keys(worked)).toEqual([
      'document.json',
      'pages/scene-1.json',
      'pages/scene-2.json',
    ])
    expect(pictureName).toBe(
      `media/${createHash('sha256').update(picture).digest('hex').slice(0, 16)}.svg`,
    )
    const doc = await readGlad(packageOf(worked, { [pictureName]: picture }))
    const bread = doc.pages[0]!.elements.find((e) => e.id === 'bread') as { src: string }
    expect(bread.src).toBe(`data:image/svg+xml;base64,${Buffer.from(picture).toString('base64')}`)
    expect(bread).toMatchObject({ role: 'picture' })
    expect(doc.kind).toBe('video')
    expect(doc.captions?.cues).toHaveLength(2)
    expectSchema(worked)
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
      ['pages/scene-1.json', 8],
      ['pages/scene-2.json', 8],
    ])
    const files = unzipSync(zip)
    expect(new TextDecoder().decode(files.kind)).toBe('video')
    expect(files[pictureName]).toEqual(picture)
    // the page shows each JSON file exactly as GladOffice lays it out (Layout)
    for (const [name, text] of Object.entries(worked))
      expect(new TextDecoder().decode(files[name]), name).toBe(text)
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
        extensions: { 'com.example': url },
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
    const page = JSON.parse(minimal['pages/p1.json']!)
    const withPage = (p: unknown) => packageOf({ ...minimal, 'pages/p1.json': JSON.stringify(p) })
    page.elements[0].note = 'x'
    await expect(readGlad(withPage(page))).rejects.toThrow(
      'unknown field pages/p1.json: elements[0].note; another tool\'s data belongs in "extensions"',
    )
    delete page.elements[0].note
    page.elements[0].extensions = { 'com.example': { note: 'x' } }
    const read = await readGlad(withPage(page))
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
    /** a level's fields in the file: its own fields with GladOffice's in `app` */
    const inFile = (all: readonly string[], app: readonly string[], more: string[] = []) =>
      [...all.filter((field) => !app.includes(field)), 'app', ...more].sort()
    // `format` and `minor` name the file: the model has neither (docs/format/README.md, Versions
    // and extensions: format + schema + minor in every format)
    expect(fields('### The document')).toEqual(
      inFile(DOC_FIELDS, APP_FIELDS.doc, ['format', 'minor']),
    )
    expect(fields('### Pages')).toEqual(inFile(PAGE_FIELDS, APP_FIELDS.page))
    const lists = Object.values(ELEMENT_FIELDS)
    const shared = lists[0]!.filter((field) => lists.every((list) => list.includes(field)))
    expect(fields('### Elements')).toEqual(inFile(shared, APP_FIELDS.element))
    // the App fields table lists every field of APP_FIELDS at its level
    const app = rows('### App fields').flatMap(([level, cell]) =>
      cell!.match(/`[A-Za-z0-9]+`/g)!.map((field) => `${level} ${code(field)}`),
    )
    expect(app.sort()).toEqual(
      [
        ...APP_FIELDS.doc.map((f) => `document ${f}`),
        ...APP_FIELDS.page.map((f) => `page ${f}`),
        ...APP_FIELDS.element.map((f) => `element ${f}`),
      ].sort(),
    )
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
