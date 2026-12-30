// SPDX-License-Identifier: Apache-2.0
// docs/spec/gladimage.md, Where it is used: the CLI reads and writes .gladimage like any picture.
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { concat, encodePng, pngChunk } from '@gladoffice/platform/png'
import { pngParts } from '@gladoffice/image-editor/formats/png-info'
import { expect, it } from 'vitest'
import {
  gladImageEntries,
  packGladImage,
  readGladImage,
  unpackGladImage,
} from '@gladoffice/image-editor/formats/gladimage'
import type { LayerData } from '@gladoffice/image-editor/codec'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function filled(rgba: number[]) {
  const data = new Uint8ClampedArray(8 * 6 * 4)
  for (let i = 0; i < data.length; i += 4) data.set(rgba, i)
  return { width: 8, height: 6, data }
}
const filledOne = new Uint8ClampedArray([9, 8, 7, 255])
const layers: LayerData[] = [
  { name: 'Paper', visible: true, opacity: 1, pixels: filled([255, 255, 255, 255]) },
  {
    name: 'Ink',
    visible: true,
    opacity: 0.5,
    pixels: filled([0, 0, 0, 255]),
    parent: 1,
    blend: 'multiply',
  },
  { name: 'Group', visible: true, opacity: 1, pixels: filled([0, 0, 0, 0]), kind: 'group', id: 1 },
]

it('convert writes and reads a .gladimage, ZIP and folder', async () => {
  const dir = tempDir()
  const files = gladImageEntries({ width: 8, height: 6, layers })
  writeFileSync(join(dir, 'a.gladimage'), packGladImage(files))
  // the folder form: the same entries as files
  for (const [name, data] of files) {
    mkdirSync(dirname(join(dir, 'b.gladimage', name)), { recursive: true })
    writeFileSync(join(dir, 'b.gladimage', name), data)
  }
  const flat = await cli(['convert', 'a.gladimage', '--to', 'png', '--out', 'a.png'], dir)
  expect(flat.code, flat.stdout).toBe(0)
  const read = await cli(['image', 'read', join(dir, 'b.gladimage'), '--part', 'layers'], dir)
  expect(read.code, read.stdout).toBe(0)
  expect(JSON.parse(read.stdout).summary).toMatch(/\.gladimage, 8 × 6 px, 3 layer\(s\)/)
  const again = await cli(['image', 'apply', join(dir, 'b.gladimage'), '--out', 'c.gladimage'], dir)
  expect(again.code, again.stdout).toBe(0)
  const back = readGladImage(unpackGladImage(readFileSync(join(dir, 'c.gladimage'))))
  expect(back.layers.map((l) => [l.name, l.kind, l.blend, l.opacity])).toEqual(
    layers.map((l) => [l.name, l.kind, l.blend, l.opacity]),
  )
  expect(back.layers[1]!.parent).toBe(back.layers[2]!.id)
  // the layers keep their ids through the command line's open and save
  expect(back.layers.map((l) => l.key)).toEqual(readGladImage(files).layers.map((l) => l.key))
  const fromPng = await cli(['convert', 'a.png', '--to', 'gladimage', '--out', 'd.gladimage'], dir)
  expect(fromPng.code, fromPng.stdout).toBe(0)
  expect(
    readGladImage(unpackGladImage(readFileSync(join(dir, 'd.gladimage')))).layers,
  ).toHaveLength(1)
})

it('a colour profile goes from a PNG into a .gladimage, through an edit of its folder, and out again', async () => {
  const dir = tempDir()
  const icc = new Uint8Array(200)
  icc.set(new TextEncoder().encode('RGB '), 16)
  const plain = encodePng(8, 6, new Uint8Array(filled([9, 8, 7, 255]).data))
  writeFileSync(
    join(dir, 'wide.png'),
    concat([
      plain.subarray(0, 33),
      pngChunk('iCCP', concat([new TextEncoder().encode('P\0\0'), deflateSync(icc)])),
      plain.subarray(33),
    ]),
  )
  writeFileSync(join(dir, 'ops.json'), '[{"op":"flip","direction":"horizontal"}]')
  const steps = [
    ['convert', 'wide.png', '--to', 'gladimage', '--out', 'w.gladimage', '--folder'],
    ['image', 'apply', 'w.gladimage', '--ops', 'ops.json'],
    ['convert', 'w.gladimage', '--to', 'png', '--out', 'back.png'],
  ]
  for (const argv of steps) {
    const done = await cli(argv, dir)
    expect(done.code, done.stdout).toBe(0)
  }
  const profiles = readdirSync(join(dir, 'w.gladimage', 'media')).filter((n) => n.endsWith('.icc'))
  expect(profiles).toHaveLength(1)
  expect(new Uint8Array(readFileSync(join(dir, 'w.gladimage', 'media', profiles[0]!)))).toEqual(icc)
  expect(pngParts(new Uint8Array(readFileSync(join(dir, 'back.png')))).icc).toEqual(icc)
})

it('the CLI writes a .gladimage folder: convert --folder, and apply in place', async () => {
  const dir = tempDir()
  writeFileSync(
    join(dir, 'a.gladimage'),
    packGladImage(gladImageEntries({ width: 8, height: 6, layers })),
  )
  const png = await cli(['convert', 'a.gladimage', '--to', 'png', '--out', 'a.png'], dir)
  expect(png.code, png.stdout).toBe(0)
  const made = await cli(
    ['convert', 'a.png', '--to', 'gladimage', '--out', 'f.gladimage', '--folder'],
    dir,
  )
  expect(made.code, made.stdout).toBe(0)
  const folder = join(dir, 'f.gladimage')
  expect(readdirSync(folder).sort()).toEqual(['image.json', 'media', 'mimetype'])
  // a note beside the picture stays; a layer file no longer named goes
  writeFileSync(join(folder, 'notes.txt'), 'mine')
  const before = readdirSync(join(folder, 'media'))
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'fill', color: '#00ff00' }]))
  const applied = await cli(['image', 'apply', folder, '--ops', join(dir, 'ops.json')], dir)
  expect(applied.code, applied.stdout).toBe(0)
  expect(statSync(folder).isDirectory()).toBe(true)
  expect(readFileSync(join(folder, 'notes.txt'), 'utf8')).toBe('mine')
  const after = readdirSync(join(folder, 'media'))
  expect(after).not.toEqual(before)
  expect(after).toHaveLength(1)
  const entries = new Map(
    ['mimetype', 'image.json', ...after.map((m) => `media/${m}`)].map((p) => [
      p,
      new Uint8Array(readFileSync(join(folder, p))),
    ]),
  )
  expect(readGladImage(entries).layers).toHaveLength(1)
})

/** the picture's entries as a folder, with image.json changed */
function folderOf(dir: string, change: object = {}, stack = layers) {
  const folder = join(dir, 'p.gladimage')
  for (const [name, data] of gladImageEntries({ width: 8, height: 6, layers: stack })) {
    mkdirSync(dirname(join(folder, name)), { recursive: true })
    writeFileSync(join(folder, name), data)
  }
  const json = join(folder, 'image.json')
  writeFileSync(json, JSON.stringify({ ...JSON.parse(readFileSync(json, 'utf8')), ...change }))
  return folder
}
const contents = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => statSync(join(folder, name)).isFile())
    .sort()
    .map((name) => [name, readFileSync(join(folder, name)).toString('base64')])

it('a .gladimage folder of a newer version is never written over', async () => {
  const dir = tempDir()
  writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'fill', color: '#00ff00' }]))
  const apply = (folder: string, ...rest: string[]) =>
    cli(['image', 'apply', folder, '--ops', join(dir, 'ops.json'), ...rest], dir)
  // a newer minor opens, and its edit goes to another file only
  const minor = folderOf(dir, { minor: 4, sparkle: 1 })
  const before = contents(minor)
  const refused = await apply(minor)
  expect(refused.code).not.toBe(0)
  expect(refused.stdout).toContain('newer GladOffice')
  const copied = await apply(minor, '--out', 'copy.gladimage')
  expect(copied.code, copied.stdout).toBe(0)
  // nor by another picture written to its path, forced or not
  writeFileSync(
    join(dir, 'a.gladimage'),
    packGladImage(gladImageEntries({ width: 8, height: 6, layers })),
  )
  const over = await cli(
    ['image', 'apply', 'a.gladimage', '--ops', 'ops.json', '--out', minor, '--force'],
    dir,
  )
  expect(over.code, over.stdout).not.toBe(0)
  expect(contents(minor)).toEqual(before)
  // a newer major is not opened
  const major = await apply(folderOf(dir, { schema: 2 }))
  expect(major.code).not.toBe(0)
  expect(major.stdout).toContain('"newer_format"')
})

it('the Info and pixels outside the canvas go into a .gladimage and come back', async () => {
  const dir = tempDir()
  const outside = { x: -1, y: 0, pixels: { width: 1, height: 1, data: filledOne } }
  const folder = folderOf(dir, {}, [{ ...layers[0]!, outside }])
  writeFileSync(
    join(dir, 'ops.json'),
    JSON.stringify([{ op: 'setDocumentInfo', title: 'Harbour' }]),
  )
  const applied = await cli(
    ['image', 'apply', folder, '--ops', 'ops.json', '--out', 'b.gladimage'],
    dir,
  )
  expect(applied.code, applied.stdout).toBe(0)
  const back = readGladImage(unpackGladImage(readFileSync(join(dir, 'b.gladimage'))))
  expect(back.info).toMatchObject({ title: 'Harbour' })
  expect(back.layers[0]!.outside).toEqual(outside)
})

it('an Info op keeps what a .gladimage says beside the known Info fields', async () => {
  const dir = tempDir()
  const info = { title: 'Pier', mood: 'calm', authors: [{ name: 'Ada', page: 'a.example' }] }
  const folder = folderOf(dir, { info })
  const saved = async (op: object) => {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify([{ op: 'setDocumentInfo', ...op }]))
    const applied = await cli(['image', 'apply', folder, '--ops', 'ops.json'], dir)
    expect(applied.code, applied.stdout).toBe(0)
    return JSON.parse(readFileSync(join(folder, 'image.json'), 'utf8')).info
  }
  expect(await saved({ title: 'Harbour' })).toEqual({ ...info, title: 'Harbour' })
  // one person twice, told apart by the role
  const twice = [
    { name: 'Sam', role: 'artist', page: 'a.example' },
    { name: 'Sam', role: 'editor', page: 'b.example' },
  ]
  const manifest = join(folder, 'image.json')
  const image = JSON.parse(readFileSync(manifest, 'utf8'))
  writeFileSync(manifest, JSON.stringify({ ...image, info: { ...info, authors: twice } }))
  expect((await saved({ title: 'Quay' })).authors).toEqual(twice)
  // the last known field gone, the others still are the file's
  expect(await saved({ title: '', authors: [] })).toEqual({ mood: 'calm' })
  expect(await saved({ title: 'Again' })).toEqual({ title: 'Again', mood: 'calm' })
})
