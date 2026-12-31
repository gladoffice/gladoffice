// SPDX-License-Identifier: Apache-2.0
// A folder save cut off at every change (docs/spec/gladdoc.md, Opened after a cut-off save): the
// folder opens, each file whole, in the app's reader and the CLI's, and the next save completes it.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { writeGlad } from '@gladoffice/artboard/export/glad-package'
import { gladFolderFormat, readGladEntries } from '@gladoffice/artboard/export/glad-codec'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { docxToGladdoc, gladdocFolderFormat, gladdocToDocx } from '@gladoffice/gladdoc'
import { gladsheetFolderFormat, gladsheetToXlsx, xlsxToGladsheet } from '@gladoffice/gladsheet'
import { HASH_NAMED, type PackageFormat } from '@gladoffice/platform/package-entries'
import {
  openPackageFolder,
  packageMimetype,
  unpackPackage,
  writePackageFolder,
  type PackageDirectory,
  type PackageFiles,
} from '@gladoffice/platform/package-folder'
import { setPackageFormats } from '@gladoffice/platform/package-formats'
import { GLAD_MIMETYPE, GLADDOC_MIMETYPE, GLADSHEET_MIMETYPE } from '@gladoffice/platform/zip-head'
import {
  readFolderInput,
  readPackageFolder,
  writePackageFolder as writeCli,
} from '../src/package-folder'
import { writeOutput } from '../src/fs'
import { nodeDirectory as directoryAt } from '../src/node-directory'
import { run, tempDir } from './helpers'

const nodeDirectory = (path: string) => directoryAt(path, writeOutput)
const fixture = (path: string) =>
  new Uint8Array(readFileSync(new URL(`../../../${path}`, import.meta.url)))

const FORMATS: Record<string, PackageFormat> = {
  [GLAD_MIMETYPE]: gladFolderFormat,
  [GLADDOC_MIMETYPE]: gladdocFolderFormat,
  [GLADSHEET_MIMETYPE]: gladsheetFolderFormat,
}
/** the readers themselves */
const parse: Record<string, (files: PackageFiles) => unknown> = {
  [GLAD_MIMETYPE]: (files) => readGladEntries(files),
  [GLADDOC_MIMETYPE]: (files) => gladdocToDocx(files),
  [GLADSHEET_MIMETYPE]: (files) => gladsheetToXlsx(files),
}
setPackageFormats(async () =>
  Object.fromEntries(Object.entries(FORMATS).map(([type, format]) => [type, async () => format])),
)

const design = async (pages: Record<string, string>): Promise<PackageFiles> =>
  unpackPackage(
    await writeGlad({
      schema: 6,
      id: 'test',
      name: 'Test',
      width: 100,
      height: 100,
      pages: Object.entries(pages).map(([id, background]) => ({ id, background, elements: [] })),
      createdAt: 0,
      updatedAt: 0,
    } as unknown as ArtboardDocument),
  )
const doc = (name: string): PackageFiles => docxToGladdoc(fixture(`fixtures/docs/${name}`))
const book = (name: string): PackageFiles => xlsxToGladsheet(fixture(`fixtures/sheets/${name}`))

/** `dir`, off from change number `at` on: neither writes nor the way back reach the disk */
function cutting(dir: PackageDirectory, at: number) {
  let changes = 0
  const step = () => {
    if (changes++ >= at) throw new Error('off')
  }
  const wrap = (inner: PackageDirectory): PackageDirectory => ({
    name: inner.name,
    list: (limit) => inner.list(limit),
    read: (name, max) => inner.read(name, max),
    ...(inner.size && { size: (name: string) => inner.size!(name) }),
    async write(name, bytes) {
      // The browser creates a new file before writing its bytes.
      if (changes === at && !name.startsWith('.')) {
        const files = await inner.list()
        if (!files.some((e) => e.name === name)) await inner.write(name, new Uint8Array())
      }
      step()
      await inner.write(name, bytes)
    },
    remove: async (name, kind) => (step(), inner.remove(name, kind)),
    directory: async (name, create) => wrap(await inner.directory(name, create)),
  })
  return { dir: wrap(dir), off: () => changes > at }
}

const texts = (files: ReadonlyMap<string, Uint8Array>) =>
  Object.fromEntries(
    [...files].map(([path, bytes]) => [path, Buffer.from(bytes).toString('latin1')]).sort(),
  )

afterEach(() => vi.restoreAllMocks())

it.each([
  [
    '.glad',
    () => design({ a: '#111111', b: '#222222', c: '#333333' }),
    () => design({ a: '#aaaaaa', c: '#cccccc', d: '#dddddd' }),
  ],
  [
    '.glad, its pages only changed,',
    () => design({ a: '#111111', b: '#222222' }),
    () => design({ a: '#aaaaaa', b: '#bbbbbb' }),
  ],
  ['.gladdoc', () => doc('12-footnotes-endnotes.docx'), () => doc('13-comments.docx')],
  ['.gladsheet', () => book('07-multi-sheets-hidden-tabs.xlsx'), () => book('17-tables.xlsx')],
] as const)(
  'a %s folder whose save was cut off at any step opens with every file whole, old or new, in the app and the CLI, and a later save completes it',
  async (_, before, after) => {
    const [old, next] = [new Map(await before()), new Map(await after())]
    const mimetype = packageMimetype(old)!
    const format = FORMATS[mimetype]!
    const root = tempDir()
    const base = join(root, 'base')
    await writeCli(base, old, undefined, format)
    const versions = [texts(old), texts(next)]
    for (let at = 0, more = true; more; at++) {
      const path = join(root, `cut-${at}`)
      cpSync(base, path, { recursive: true })
      const cut = cutting(nodeDirectory(path), at)
      await writePackageFolder(cut.dir, next, undefined, format).catch(() => {})
      more = cut.off()
      let told = 0
      const opened = await openPackageFolder(
        nodeDirectory(path),
        [mimetype],
        undefined,
        () => told++,
      )
      const shown = texts(opened)
      for (const [file, text] of Object.entries(shown))
        expect(
          versions.some((version) => version[file] === text),
          `${file}, cut at ${at}`,
        ).toBe(true)
      await expect(
        (async () => parse[mimetype]!(opened))(),
        `read, cut at ${at}`,
      ).resolves.toBeDefined()
      // before the note there is nothing to tell, nor when nothing was cut
      expect(told, `told, cut at ${at}`).toBe(more && at > 0 ? 1 : 0)
      const onDisk = readPackageFolder(path)
      expect(texts(await readFolderInput(path, format)), `the CLI, cut at ${at}`).toEqual(shown)
      expect(readPackageFolder(path), 'reading writes nothing').toEqual(onDisk)
      // eleven minutes later
      const later = Date.now() + 11 * 60_000
      vi.spyOn(Date, 'now').mockReturnValue(later)
      // what was opened, saved: what the cut-off save had added whole stays in the folder
      const kept = join(root, `kept-${at}`)
      cpSync(path, kept, { recursive: true })
      if (at % 2) await writeCli(kept, opened, undefined, format)
      else await writePackageFolder(nodeDirectory(kept), opened, undefined, format)
      const after = Object.values(texts(readPackageFolder(kept)))
      const added = Object.entries(texts(onDisk)).filter(
        ([file]) => !(file in versions[0]!) && !HASH_NAMED.test(file),
      )
      for (const [file, text] of added)
        if (text && text === versions[1]![file])
          expect(after.includes(text), `${file} is kept, cut at ${at}`).toBe(true)
      expect(
        texts(await openPackageFolder(nodeDirectory(kept), [mimetype], undefined, () => told++)),
        `what was opened, saved, cut at ${at}`,
      ).toEqual(shown)
      expect(told).toBe(more && at > 0 ? 1 : 0)
      if (at % 2) await writePackageFolder(nodeDirectory(path), next, undefined, format)
      else await writeCli(path, next, undefined, format)
      vi.restoreAllMocks()
      told = 0
      const again = await openPackageFolder(
        nodeDirectory(path),
        [mimetype],
        undefined,
        () => told++,
      )
      expect(texts(again), `saved again, cut at ${at}`).toEqual(versions[1])
      expect(told).toBe(0)
    }
  },
  120_000,
)

/** a design folder whose save was cut off once a page had been replaced */
async function halfSaved(): Promise<string> {
  const path = join(tempDir(), 'cut.glad')
  await writeCli(path, await design({ a: '#111111', b: '#222222' }), undefined, gladFolderFormat)
  // the note, page c, three copies (a, b, the manifest), then page a
  const cut = cutting(nodeDirectory(path), 6)
  const next = await design({ a: '#aaaaaa', b: '#bbbbbb', c: '#cccccc' })
  await writePackageFolder(cut.dir, next, undefined, gladFolderFormat).catch(() => {})
  return path
}

/** a workbook folder with a sheet more for each name, each one save after the other */
async function sheetVersions(...names: string[]) {
  const dir = tempDir()
  const path = join(dir, 'book.gladsheet')
  await writeCli(path, book('07-multi-sheets-hidden-tabs.xlsx'), undefined, gladsheetFolderFormat)
  const versions = [readPackageFolder(path)]
  for (const name of names) {
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addSheet', name }]))
    const r = await run(['sheet', 'apply', path, '--ops', ops, '--json'])
    expect(r.code, r.stdout + r.stderr).toBe(0)
    versions.push(readPackageFolder(path))
  }
  return versions
}

it('a sheet written whole by a cut-off save is shown, stays shown through a second cut, and is never deleted', async () => {
  const [old, orders, both] = await sheetVersions('Orders', 'Sales')
  const added = (from: PackageFiles, to: PackageFiles) =>
    [...to.keys()].filter((name) => /^sheets\/.*\.gst$/.test(name) && !from.has(name))
  const [first] = added(old!, orders!)
  const [second] = added(orders!, both!)
  let now = Date.now()
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  // one save adds both, or the second adds Sales over what the first left
  for (const saves of [[both!], [orders!, both!]])
    for (let at = 0, more = true; more; at++) {
      const path = join(tempDir(), 'book.gladsheet')
      await writeCli(path, old!, undefined, gladsheetFolderFormat)
      for (const next of saves) {
        const cut = cutting(nodeDirectory(path), at)
        await writePackageFolder(cut.dir, next, undefined, gladsheetFolderFormat).catch(() => {})
        more = cut.off()
        now += 11 * 60_000
      }
      // the sheet it was cut off in, as a browser makes a file: empty
      const there = readPackageFolder(path)
      if (!there.has(second!)) writeFileSync(join(path, second!), '')
      const opened = await openPackageFolder(nodeDirectory(path), [GLADSHEET_MIMETYPE])
      if (there.get(first!)?.length && more && at > 0) {
        expect(opened.has(first!), `shown, cut at ${at}`).toBe(true)
        expect(texts(await readFolderInput(path, gladsheetFolderFormat))).toEqual(texts(opened))
        await writeCli(path, opened, undefined, gladsheetFolderFormat)
        expect(readPackageFolder(path).get(first!)).toEqual(there.get(first!))
      }
    }
}, 120_000)

it('a command that reads the folder twice warns of the cut-off save once', async () => {
  const [old, next] = await sheetVersions('Orders')
  const path = join(tempDir(), 'cut.gladsheet')
  await writeCli(path, old!, undefined, gladsheetFolderFormat)
  const cut = cutting(nodeDirectory(path), 2)
  await writePackageFolder(cut.dir, next!, undefined, gladsheetFolderFormat).catch(() => {})
  const r = await run(['sheet', 'check', path, '--json'])
  const { warnings } = r.json() as { warnings?: { code: string }[] }
  expect(warnings?.filter(({ code }) => code === 'save_cut_off')).toHaveLength(1)
})

it('the CLI warns that the last save was cut off, and reads the design', async () => {
  const path = await halfSaved()
  const r = await run(['design', 'read', path, '--json'])
  expect(r.code, r.stdout).toBe(0)
  const { warnings } = r.json() as { warnings?: { code: string }[] }
  expect(warnings?.map(({ code }) => code)).toEqual(['save_cut_off'])
})

it('a page someone changed after the cut is shown as they left it', async () => {
  const path = await halfSaved()
  const mine = (await design({ b: '#123456' })).get('pages/b.json')!
  writeFileSync(join(path, 'pages', 'b.json'), mine)
  const opened = await openPackageFolder(nodeDirectory(path), [GLAD_MIMETYPE])
  expect(opened.get('pages/b.json')).toEqual(mine)
})

it('without its note a folder with a page the design does not list is refused as before', async () => {
  const path = join(tempDir(), 'odd.glad')
  await writeCli(path, await design({ a: '#111111' }), undefined, gladFolderFormat)
  writeFileSync(
    join(path, 'pages', 'x.json'),
    (await design({ x: '#222222' })).get('pages/x.json')!,
  )
  const r = await run(['design', 'read', path, '--json'])
  expect(r.code).toBe(2)
  expect(r.stdout + r.stderr).toMatch(/pages\/x\.json/)
})
