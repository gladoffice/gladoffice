// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { TEXTURE_KINDS, type TextureSpec } from '../types'
import {
  LEVELS,
  textureField,
  textureFill,
  textureLevels,
  texturePalette,
  texturePng,
  textureSrc,
  tileColour,
} from './procedural'
import { retintTile } from './tile'

const SIZE = 128
const spec = (kind: TextureSpec['kind'], extra: Partial<TextureSpec> = {}): TextureSpec => ({
  kind,
  seed: 7,
  scale: 1,
  contrast: 0.5,
  blend: 'multiply',
  opacity: 0.6,
  base: '#d0c4a8',
  ...extra,
})

/** mean absolute difference between pixel pairs */
const diff = (a: number[], b: number[]) =>
  a.reduce((s, v, i) => s + Math.abs(v - b[i]!), 0) / a.length

describe('procedural textures', () => {
  it('every texture tiles seamlessly left to right and top to bottom', () => {
    for (const kind of TEXTURE_KINDS) {
      const px = Array.from(textureLevels(spec(kind), SIZE))
      const at = (x: number, y: number) => px[y * SIZE + x]!
      const col = (x: number) => Array.from({ length: SIZE }, (_, y) => at(x, y))
      const row = (y: number) => Array.from({ length: SIZE }, (_, x) => at(x, y))
      // a neighbour inside the tile, on average, against the pair across the seam
      let inX = 0
      let inY = 0
      for (let i = 0; i < SIZE - 1; i++) {
        inX += diff(col(i), col(i + 1))
        inY += diff(row(i), row(i + 1))
      }
      inX /= SIZE - 1
      inY /= SIZE - 1
      const seamX = diff(col(SIZE - 1), col(0))
      const seamY = diff(row(SIZE - 1), row(0))
      expect(seamX, `${kind} left/right`).toBeLessThanOrEqual(inX * 1.6 + 0.3)
      expect(seamY, `${kind} top/bottom`).toBeLessThanOrEqual(inY * 1.6 + 0.3)
      // and the texture has marks at all
      expect(new Set(px).size, kind).toBeGreaterThan(2)
    }
  })

  it('a texture is the same for the same seed and differs for another', () => {
    for (const kind of TEXTURE_KINDS) {
      expect(texturePng(spec(kind), SIZE)).toEqual(texturePng(spec(kind), SIZE))
      expect(textureLevels(spec(kind, { seed: 8 }), SIZE)).not.toEqual(
        textureLevels(spec(kind), SIZE),
      )
    }
  })

  it('a texture tile is a small indexed PNG', () => {
    for (const kind of TEXTURE_KINDS) {
      const png = texturePng(spec(kind))
      expect([...png.subarray(1, 4)]).toEqual([80, 78, 71])
      // IHDR: 256 × 256, bit depth 4, colour type 3 (indexed)
      const view = new DataView(png.buffer, png.byteOffset)
      expect(view.getUint32(16)).toBe(256)
      expect([png[24], png[25]]).toEqual([4, 3])
      expect(png.length, kind).toBeLessThan(48 * 1024)
    }
  })

  it('contrast 0 leaves a flat ground', () => {
    expect(new Set(textureLevels(spec('concrete', { contrast: 0 }), 32))).toEqual(new Set([0]))
    expect(Math.max(...textureLevels(spec('halftone', { contrast: 1 }), 64))).toBe(LEVELS - 1)
  })

  it('a translucent base gives a translucent tile', () => {
    const png = texturePng(spec('noise', { base: 'transparent' }), 32)
    expect(Buffer.from(png).includes(Buffer.from('tRNS'))).toBe(true)
    expect(Buffer.from(texturePng(spec('noise'), 32)).includes(Buffer.from('tRNS'))).toBe(false)
  })

  it('a texture fill is a tiled picture that remembers its settings', () => {
    const fill = textureFill(spec('wood', { scale: 0.5 }), 2)
    expect(fill).toMatchObject({ mode: 'tile', tile: { width: 256, height: 256 } })
    expect(fill.src).toMatch(/^data:image\/png;base64,/)
    expect(fill.texture).toMatchObject({ kind: 'wood', seed: 7, scale: 0.5 })
  })

  it("a colour's alpha carries into the tile", () => {
    const two = (ink: string, base = '#ffffff') =>
      texturePalette(spec('noise', { colors: [ink, '#ffffff'], blend: 'normal', opacity: 1, base }))
    expect([...two('#ff000000')]).not.toEqual([...two('#ff0000')])
    // a fully transparent base is no base: like 'transparent', the tile is translucent
    const clear = texturePalette(spec('noise', { base: '#ff000000' }))
    expect(Math.min(...[...clear].filter((_, i) => i % 4 === 3))).toBeLessThan(255)
    expect([...clear]).toEqual([...texturePalette(spec('noise', { base: 'transparent' }))])
  })

  it('a named base colour tints the tile', () => {
    expect([...texturePalette(spec('noise', { base: 'red' }))]).toEqual([
      ...texturePalette(spec('noise', { base: '#ff0000' })),
    ])
  })

  it('a texture keeps its field when only the palette or contrast changes', () => {
    expect(textureField('terrazzo', 7, 64)).toBe(textureField('terrazzo', 7, 64))
    expect(textureField('terrazzo', 8, 64)).not.toBe(textureField('terrazzo', 7, 64))
  })

  it('a retinted tile is the tile the generator makes for the new colours', () => {
    const light = spec('paper', { colors: ['#f3f5eb', '#d8dccb'], base: '#f3f5eb', opacity: 0.2 })
    const dark = { ...light, colors: ['#1b1f17', '#363a29'] as [string, string], base: '#1b1f17' }
    expect(retintTile(textureSrc(light, SIZE), dark)).toBe(textureSrc(dark, SIZE))
    // a tile that is not the generator's indexed PNG cannot be retinted
    expect(retintTile('data:image/webp;base64,UklGRg==', dark)).toBeNull()
  })

  it("a tile's colour is its pixels averaged", () => {
    const flat = spec('paper', {
      colors: ['#204060', '#204060'],
      base: '#204060',
      opacity: 1,
      blend: 'normal',
    })
    expect(tileColour(textureSrc(flat, SIZE))).toBe('#204060')
    const grain = spec('noise', {
      colors: ['#000000', '#ffffff'],
      base: '#ffffff',
      opacity: 0.5,
      blend: 'normal',
    })
    const mean = tileColour(textureSrc(grain, SIZE))!
    expect(mean).toMatch(/^#[0-9a-f]{6}$/)
    expect(mean).not.toBe('#ffffff')
    expect(tileColour('data:image/webp;base64,UklGRg==')).toBeNull()
  })

  it('a tile whose picture data inflates far past its size is read only up to its size', async () => {
    // a real tile, its IDAT swapped for 200 MB of zeros (about 200 KB zlib-compressed)
    const { createDeflate } = await import('node:zlib')
    const tile = textureSrc(spec('noise'), SIZE)
    const png = Uint8Array.from(atob(tile.slice(tile.indexOf(',') + 1)), (c) => c.charCodeAt(0))
    const view = new DataView(png.buffer)
    // deflated a megabyte at a time, so the test itself never holds 200 MB
    const deflate = createDeflate({ level: 9 })
    const packed: Buffer[] = []
    deflate.on('data', (chunk: Buffer) => packed.push(chunk))
    const done = new Promise((resolve) => deflate.on('end', resolve))
    const block = Buffer.alloc(1 << 20)
    for (let i = 0; i < 200; i++)
      if (!deflate.write(block)) await new Promise((r) => deflate.once('drain', r))
    deflate.end()
    await done
    const bomb = new Uint8Array(Buffer.concat(packed))
    const parts: Uint8Array[] = [png.subarray(0, 8)]
    for (let at = 8; at < png.length;) {
      const length = view.getUint32(at)
      const type = png.subarray(at + 4, at + 8)
      const body =
        String.fromCharCode(...type) === 'IDAT' ? bomb : png.subarray(at + 8, at + 8 + length)
      const head = new Uint8Array(8)
      new DataView(head.buffer).setUint32(0, body.length)
      head.set(type, 4)
      // the CRC is not checked by the reader
      parts.push(head, body, new Uint8Array(4))
      at += 12 + length
    }
    const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
    let offset = 0
    for (const p of parts) {
      bytes.set(p, offset)
      offset += p.length
    }
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    const before = process.resourceUsage().maxRSS * 1024
    tileColour(`data:image/png;base64,${btoa(binary)}`)
    expect(process.resourceUsage().maxRSS * 1024 - before).toBeLessThan(100 * 1024 * 1024)
  }, 60_000)
})
