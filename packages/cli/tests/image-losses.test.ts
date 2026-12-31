// SPDX-License-Identifier: Apache-2.0
// What a picture file holds beside its picture, on the command line (docs/spec/
// image-editor.md, What a file holds beside the picture): never dropped in place without a
// word, and carried where the format has room.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { zlibSync } from 'fflate'
import { expect, it } from 'vitest'
import { concat, pngChunk } from '@gladoffice/platform/png'
import { readPng16, writePng16 } from '@gladoffice/platform/png16'
import { pngProfile } from '@gladoffice/image-editor/formats/png-info'
import { decodePsd, encodePsd } from '@gladoffice/image-editor/formats/psd'
import { encodeTiff, readTiff16 } from '@gladoffice/image-editor/formats/tiff'
import { en } from '@gladoffice/image-editor/late/en'
import { run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))

/** a TIFF of two pages: ours of one, its directory once more at the end as the next page's */
function twoPages(): Uint8Array {
  const data = new Uint8ClampedArray(64).fill(200)
  const one = encodeTiff({ width: 4, height: 4, data })
  const le = one[0] === 0x49
  const read = new DataView(one.buffer, one.byteOffset)
  const first = read.getUint32(4, le)
  const next = first + 2 + read.getUint16(first, le) * 12
  const out = concat([one, one.subarray(first, next + 4)])
  new DataView(out.buffer).setUint32(next, one.length, le)
  return out
}

/** a 4 × 4 PNG with `chunks` after its header */
function png(...chunks: Uint8Array[]): Uint8Array {
  const p = new PNG({ width: 4, height: 4 })
  p.data.fill(120)
  const bytes = new Uint8Array(PNG.sync.write(p))
  return concat([bytes.subarray(0, 33), ...chunks, bytes.subarray(33)])
}

/** an RGB profile whose primaries are not told: not sRGB */
const profile = (() => {
  const icc = new Uint8Array(140)
  icc.set(ascii('RGB '), 16)
  return icc
})()

function flip(dir: string): string {
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'flip', direction: 'horizontal' }]))
  return ops
}

it('image read says what a PSD keeps though no picture shows it, as the app does', async () => {
  const dir = tempDir()
  const pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) }
  const layer = { name: 'a', visible: true, opacity: 1, pixels, psdKept: { fillOpacity: 0.4 } }
  writeFileSync(join(dir, 'a.psd'), encodePsd([layer], 4, 4, pixels))
  const read = await cli(['image', 'read', 'a.psd'], dir)
  expect(read.code, read.stdout + read.stderr).toBe(0)
  expect(JSON.parse(read.stdout).warnings).toEqual([
    expect.objectContaining({
      code: 'content_not_shown',
      message: `a.psd: ${en.lossUndrawn.replace('{items}', 'Fill opacity')}`,
    }),
  ])
})

/** a folder with a.psd, a picture on an artboard */
function boardDir(): string {
  const dir = tempDir()
  const pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) }
  const rect = { top: 0, left: 0, bottom: 4, right: 2 }
  const board = {
    id: 1,
    kind: 'group' as const,
    name: 'Board',
    visible: true,
    opacity: 1,
    pixels,
    psdKept: { artboard: { rect } },
  }
  const layer = { name: 'a', visible: true, opacity: 1, pixels, parent: 1 }
  writeFileSync(join(dir, 'a.psd'), encodePsd([board, layer], 4, 4, pixels))
  return dir
}

it('image apply names the artboards a turn takes, and does not turn them in place', async () => {
  const dir = boardDir()
  const ops = flip(dir)
  const refused = await cli(['image', 'apply', 'a.psd', '--ops', ops], dir)
  expect(refused.code, refused.stdout + refused.stderr).toBe(1)
  expect(JSON.parse(refused.stdout || refused.stderr).message).toContain(en.lossArtboards)
  for (const out of ['b.psd', 'b.png']) {
    const r = await cli(['image', 'apply', 'a.psd', '--ops', ops, '--out', out], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const { message } = JSON.parse(r.stdout).warnings[0]
    expect(message.split(en.lossArtboards)).toHaveLength(2)
  }
})

/** a PSD with one vertical guide 2 px from the left: Photoshop's resource 1032 */
function guidedPsd(): Uint8Array {
  const pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) }
  const psd = encodePsd([{ name: 'a', visible: true, opacity: 1, pixels }], 4, 4, pixels)
  const guides = new Uint8Array(34)
  guides.set(ascii('8BIM'))
  const view = new DataView(guides.buffer)
  for (const [at, value] of [
    [8, 21],
    [12, 1],
    [16, 576],
    [20, 576],
    [24, 1],
    [28, 64],
  ] as const)
    view.setUint32(at, value)
  view.setUint16(4, 1032)
  // the image resources follow the colour mode's data, their length first
  const start = 34 + new DataView(psd.buffer, psd.byteOffset).getUint32(26)
  const out = concat([psd.subarray(0, start), guides, psd.subarray(start)])
  const length = new DataView(out.buffer)
  length.setUint32(start - 4, length.getUint32(start - 4) + guides.length)
  return out
}

it('image apply keeps the guides of a PSD, and names them where a turn or a new size takes them', async () => {
  const dir = tempDir()
  const guided = guidedPsd()
  const keeps = (name: string) => decodePsd(readFileSync(join(dir, name))).undrawn
  writeFileSync(join(dir, 'a.psd'), guided)
  expect(keeps('a.psd')).toEqual(['guides'])
  const rename = join(dir, 'rename.json')
  writeFileSync(rename, JSON.stringify([{ op: 'renameLayer', layer: 0, name: 'b' }]))
  const kept = await cli(['image', 'apply', 'a.psd', '--ops', rename], dir)
  expect(kept.code, kept.stdout + kept.stderr).toBe(0)
  expect(keeps('a.psd')).toEqual(['guides'])
  const resize = join(dir, 'resize.json')
  writeFileSync(resize, JSON.stringify([{ op: 'imageSize', width: 8, height: 8 }]))
  for (const ops of [flip(dir), resize]) {
    const refused = await cli(['image', 'apply', 'a.psd', '--ops', ops], dir)
    expect(refused.code, refused.stdout + refused.stderr).toBe(1)
    expect(JSON.parse(refused.stdout || refused.stderr).message).toContain(en.lossGuides)
    const r = await cli(['image', 'apply', 'a.psd', '--ops', ops, '--out', 'b.psd', '--force'], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).warnings[0].message).toContain(en.lossGuides)
    expect(keeps('b.psd')).toEqual([])
  }
})

it('image apply does not turn artboards in place when a later op is rejected', async () => {
  const dir = boardDir()
  // the ops before the rejected one run again, on the file opened anew
  const some = join(dir, 'some.json')
  writeFileSync(some, JSON.stringify([{ op: 'flip', direction: 'horizontal' }, { op: 'nope' }]))
  const before = readFileSync(join(dir, 'a.psd'))
  const partly = await cli(['image', 'apply', 'a.psd', '--ops', some, '--mode', 'best-effort'], dir)
  expect(partly.code, partly.stdout + partly.stderr).toBe(1)
  expect(JSON.parse(partly.stdout || partly.stderr).message).toContain(en.lossArtboards)
  expect(readFileSync(join(dir, 'a.psd')).equals(before)).toBe(true)
})

it('image apply never writes a multi-page TIFF or a 16-bit PNG over itself', async () => {
  const dir = tempDir()
  const ops = flip(dir)
  // not one colour: a flip of that changes nothing
  const rows = writePng16(2, 1, 1)
  rows.row(Uint16Array.of(0, 40000))
  const deep = rows.end()
  for (const [name, bytes, what] of [
    ['scan.tif', twoPages(), 'other pages'],
    ['deep.png', deep, 'more than 8 bits per channel'],
  ] as const) {
    const path = join(dir, name)
    writeFileSync(path, bytes)
    const refused = await cli(['image', 'apply', path, '--ops', ops], dir)
    expect(refused.code, refused.stdout + refused.stderr).toBe(1)
    const error = JSON.parse(refused.stdout || refused.stderr)
    expect(error.code).toBe('invalid_argument')
    expect(error.message).toContain(what)
    expect(error.suggestion).toMatch(/--out/)
    expect(readFileSync(path).equals(Buffer.from(bytes))).toBe(true)
    // to another file it is written, with the warning
    const out = await cli(['image', 'apply', path, '--ops', ops, '--out', `new-${name}`], dir)
    expect(out.code, out.stdout + out.stderr).toBe(0)
    expect(JSON.parse(out.stdout).warnings).toEqual([
      expect.objectContaining({ code: 'content_not_kept', message: expect.stringContaining(what) }),
    ])
    // the user's own choice to replace it
    const forced = await cli(['image', 'apply', path, '--ops', ops, '--out', path, '--force'], dir)
    expect(forced.code, forced.stdout + forced.stderr).toBe(0)
    expect(readFileSync(path).equals(Buffer.from(bytes))).toBe(false)
  }
})

it('image apply keeps 16 bits a channel under adjustment layers, in place and as TIFF', async () => {
  const dir = tempDir()
  const samples = Uint16Array.from({ length: 4 * 3 }, (_, i) => 1000 + i * 4321)
  const out = writePng16(4, 1, 3)
  out.row(samples)
  // the profile of a wide-gamut picture stays, as its samples are not converted here
  const plain = out.end()
  const icc = pngChunk('iCCP', concat([ascii('P\0\0'), zlibSync(profile)]))
  const path = join(dir, 'deep.png')
  writeFileSync(path, concat([plain.subarray(0, 33), icc, plain.subarray(33)]))
  const read = await cli(['image', 'read', path], dir)
  expect(JSON.parse(read.stdout).warnings[0].message).toContain(en.lossDeep)
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, JSON.stringify([{ op: 'invertColors', asLayer: true }]))
  const rows = (found: ReturnType<typeof readPng16>) => {
    const all: number[] = []
    found!.each((row) => all.push(...row))
    return all
  }
  const inverted = [...samples].map((v) => 65535 - v)
  const tiff = await cli(['image', 'apply', path, '--ops', ops, '--out', 'deep.tif'], dir)
  expect(tiff.code, tiff.stdout + tiff.stderr).toBe(0)
  expect(JSON.parse(tiff.stdout).warnings ?? []).toEqual([])
  expect(rows(readTiff16(readFileSync(join(dir, 'deep.tif'))))).toEqual(inverted)
  const r = await cli(['image', 'apply', path, '--ops', ops], dir)
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(rows(readPng16(readFileSync(path)))).toEqual(inverted)
  expect(pngProfile(readFileSync(path))).toEqual(profile)
  // one that mixes channels
  writeFileSync(ops, JSON.stringify([{ op: 'desaturate', asLayer: true }]))
  const mixed = await cli(['image', 'apply', path, '--ops', ops, '--out', 'grey.tif'], dir)
  expect(mixed.code, mixed.stdout + mixed.stderr).toBe(0)
  const [r0, g0, b0] = inverted as [number, number, number]
  expect(rows(readTiff16(readFileSync(join(dir, 'grey.tif'))))[0]).toBe(
    Math.round(0.299 * r0 + 0.587 * g0 + 0.114 * b0),
  )
  // on the pixels it would end them
  writeFileSync(ops, JSON.stringify([{ op: 'invertColors' }]))
  const refused = await cli(['image', 'apply', path, '--ops', ops], dir)
  expect(refused.code).toBe(1)
  expect(JSON.parse(refused.stdout || refused.stderr).suggestion).toContain('"asLayer": true')
  // a plain conversion
  const converted = await cli(['convert', path, 'copy.tif'], dir)
  expect(converted.code, converted.stdout + converted.stderr).toBe(0)
  expect(rows(readTiff16(readFileSync(join(dir, 'copy.tif'))))).toEqual(inverted)
})

it('image apply warns of content only where the written file lacks it', async () => {
  const dir = tempDir()
  const deep = new Uint8Array(
    PNG.sync.write(new PNG({ width: 4, height: 4 }), { bitDepth: 16 } as never),
  )
  writeFileSync(join(dir, 'deep.png'), deep)
  writeFileSync(join(dir, 'plain.png'), png())
  const ops = join(dir, 'ops.json')
  for (const [name, op] of [
    ['plain.png', { op: 'insertPicture', name: 'deep.png' }],
    ['deep.png', { op: 'setDocumentInfo', title: 'Pier' }],
  ] as const) {
    writeFileSync(ops, JSON.stringify([op]))
    const r = await cli(['image', 'apply', join(dir, name), '--ops', ops], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    expect(JSON.parse(r.stdout).warnings ?? [], name).toEqual([])
  }
})

it("image apply keeps a PSD's Fill opacity in place, and warns where another format shows none", async () => {
  const dir = tempDir()
  const path = join(dir, 'layers.psd')
  const pixels = { width: 4, height: 4, data: new Uint8ClampedArray(64).fill(200) }
  const layer = { name: 'a', visible: true, opacity: 1, pixels, psdKept: { fillOpacity: 0.4 } }
  writeFileSync(path, encodePsd([layer], 4, 4, pixels))
  const r = await cli(['image', 'apply', path, '--ops', flip(dir)], dir)
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(JSON.parse(r.stdout).warnings ?? []).toEqual([])
  expect(decodePsd(readFileSync(path)).layers[0]!.psdKept).toEqual({ fillOpacity: 0.4 })
  for (const args of [
    ['image', 'apply', path, '--ops', flip(dir), '--out', 'flat.png'],
    ['convert', path, 'flat2.png'],
  ]) {
    const out = await cli(args, dir)
    expect(out.code, out.stdout + out.stderr).toBe(0)
    expect(JSON.parse(out.stdout).warnings).toEqual([
      expect.objectContaining({ message: expect.stringContaining('Fill opacity') }),
    ])
  }
})

it('image apply turns a PNG as its EXIF says', async () => {
  const dir = tempDir()
  const p = new PNG({ width: 4, height: 2 })
  // red at the stored top left: orientation 6 shows it at the top right of 2 × 4
  p.data.fill(255)
  p.data.set([255, 0, 0, 255], 0)
  const bytes = new Uint8Array(PNG.sync.write(p))
  const exif = concat([
    ascii('II*\0\x08\0\0\0\x01\0\x12\x01\x03\0\x01\0\0\0\x06\0\0\0'),
    new Uint8Array(4),
  ])
  const path = join(dir, 'turned.png')
  writeFileSync(path, concat([bytes.subarray(0, 33), pngChunk('eXIf', exif), bytes.subarray(33)]))
  const ops = join(dir, 'ops.json')
  writeFileSync(ops, '[]')
  const out = join(dir, 'new.png')
  const r = await cli(['image', 'apply', path, '--ops', ops, '--out', out], dir)
  expect(r.code, r.stdout + r.stderr).toBe(0)
  const saved = PNG.sync.read(readFileSync(out))
  expect([saved.width, saved.height]).toEqual([2, 4])
  expect([...saved.data.subarray(4, 8)]).toEqual([255, 0, 0, 255])
})

it("image apply keeps a PNG's colour profile, gamma and EXIF", async () => {
  const dir = tempDir()
  const exif = concat([
    ascii('II*\0\x08\0\0\0\x01\0\x0f\x01\x02\0\x04\0\0\0Cam\0'),
    new Uint8Array(4),
  ])
  const source = png(
    pngChunk('iCCP', concat([ascii('P\0\0'), zlibSync(profile)])),
    pngChunk('gAMA', [0, 0, 0xb1, 0x8f]),
    pngChunk('eXIf', exif),
  )
  const path = join(dir, 'shot.png')
  writeFileSync(path, source)
  const r = await cli(['image', 'apply', path, '--ops', flip(dir)], dir)
  expect(r.code, r.stdout + r.stderr).toBe(0)
  expect(JSON.parse(r.stdout).warnings ?? []).toEqual([])
  const saved = readFileSync(path)
  expect(pngProfile(saved)).toEqual(profile)
  expect(saved.includes('gAMA')).toBe(true)
  expect(saved.includes(Buffer.from(exif))).toBe(true)
  expect(PNG.sync.read(saved).width).toBe(4)
})

it('image apply keeps the people marked in a photo until it is turned', async () => {
  const dir = tempDir()
  const xmp =
    '<rdf:Description dc:title="Pier"><mwg-rs:Regions>Ada</mwg-rs:Regions></rdf:Description>'
  const chunk = pngChunk('iTXt', concat([ascii('XML:com.adobe.xmp\0\0\0\0\0'), ascii(xmp)]))
  writeFileSync(join(dir, 'photo.png'), png(chunk))
  const ops = join(dir, 'light.json')
  writeFileSync(ops, JSON.stringify([{ op: 'brightnessContrast', brightness: 15 }]))
  for (const [file, kept] of [
    [ops, true],
    [flip(dir), false],
  ] as const) {
    const r = await cli(['image', 'apply', 'photo.png', '--ops', file], dir)
    expect(r.code, r.stdout + r.stderr).toBe(0)
    const saved = readFileSync(join(dir, 'photo.png'))
    expect([saved.includes('Pier'), saved.includes('Ada')]).toEqual([true, kept])
  }
})
