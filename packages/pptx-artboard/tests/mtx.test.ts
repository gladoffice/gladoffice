// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { decodeMtx } from '../src/mtx'
import { decodeLzcomp } from '../src/mtx-lzcomp'
import { MTX_MAX_BYTES, MtxReader } from '../src/mtx-binary'
import { ctf, FontBytes, lzcomp, mtx, sum32, table } from './mtx-fixtures'

it('LZCOMP decodes literals, dictionary copies and all duplicate commands', () => {
  expect(
    decodeLzcomp(lzcomp([65, 66, { duplicate: 2 }, { duplicate: 4 }, { duplicate: 6 }]), 0xffffff),
  ).toEqual(Uint8Array.of(65, 66, 65, 255, 255))
  expect(decodeLzcomp(lzcomp([{ length: 4, distance: 1 }]), 0xffffff)).toEqual(
    Uint8Array.of(255, 255, 255, 255),
  )
})

it('LZCOMP decodes multi-symbol lengths, distances and run-length data', () => {
  const prefix = Uint8Array.from({ length: 800 }, (_, index) => index % 256)
  const tokens = [...prefix, { length: 37, distance: 512 }]
  const expected = new Uint8Array(837)
  expected.set(prefix)
  expected.set(prefix.subarray(252, 289), 800)
  expect(decodeLzcomp(lzcomp(tokens), 0xffffff)).toEqual(expected)
  expect(decodeLzcomp(lzcomp([240, 3, 240, 5, 65, 240, 0], { runLength: true }), 0xffffff)).toEqual(
    Uint8Array.of(3, 65, 65, 65, 65, 65, 240),
  )
})

it('MTX reconstructs simple and composite glyphs with long loca and valid checksums', () => {
  const simple = new FontBytes()
    .word(1)
    .compact(2)
    .byte(11, 1, 10)
    .byte(10, 20, 10)
    .compact(0)
    .compact(0)
    .finish()
  const composite = new FontBytes().word(-1, 0, 0, 10, 20, 3, 1, 0, 0).finish()
  const input = mtx(ctf([new FontBytes().word(0).finish(), simple, composite]))
  const output = decodeMtx(input)!
  expect(output).not.toBeNull()
  expect(sum32(output)).toBe(0xb1b0afba)
  expect(
    new DataView(table(output, 'head').buffer, table(output, 'head').byteOffset).getInt16(50),
  ).toBe(1)
  const loca = new DataView(table(output, 'loca').buffer, table(output, 'loca').byteOffset)
  expect([0, 1, 2, 3].map((i) => loca.getUint32(i * 4))).toEqual([0, 0, 30, 48])
  const glyph = new DataView(table(output, 'glyf').buffer, table(output, 'glyf').byteOffset)
  expect([0, 2, 4, 6, 8, 10, 12].map((offset) => glyph.getInt16(offset))).toEqual([
    1, 0, 0, 10, 20, 2, 0,
  ])
  expect(glyph.getInt16(30)).toBe(-1)
})

it('MTX restores glyph push values, hop codes and separate instructions', () => {
  const glyph = new FontBytes().word(1).compact(0).byte(1, 0).compact(10).compact(2).finish()
  const push = Uint8Array.of(7, 9, 251, 11, 252, 13, 15)
  const output = decodeMtx(mtx(ctf([glyph]), push, Uint8Array.of(0x21, 0x21)))!
  expect(output).not.toBeNull()
  const glyf = table(output, 'glyf')
  const view = new DataView(glyf.buffer, glyf.byteOffset)
  const program = glyf.subarray(14, 14 + view.getUint16(12))
  expect(program).toEqual(Uint8Array.of(0x40, 10, 7, 9, 7, 11, 7, 11, 13, 11, 15, 11, 0x21, 0x21))
})

it('MTX does not mutate its input', () => {
  const input = mtx(ctf([new FontBytes().word(0).finish()]))
  const original = input.slice()
  expect(decodeMtx(input)).not.toBeNull()
  expect(input).toEqual(original)
})

function magnitude(values: number[]): Uint8Array {
  const bits: number[] = []
  for (const value of values) {
    bits.push(...Array<number>(Math.abs(value)).fill(1), 0)
    if (value) bits.push(value < 0 ? 1 : 0)
  }
  const output = new Uint8Array(Math.ceil(bits.length / 8))
  bits.forEach((bit, offset) => (output[offset >> 3] |= bit << (offset % 8)))
  return output
}

it('MTX reconstructs cvt, hdmx and VDMX tables', () => {
  const glyphs = Array.from({ length: 3 }, () => new FontBytes().word(0).finish())
  const cvt = new FontBytes().word(5).byte(10, 239, 2, 248, 5, 238).word(-32768).byte(0).finish()
  const hhea = new Uint8Array(36)
  new DataView(hhea.buffer).setUint16(34, 2)
  const hmtx = new FontBytes().word(500, 0, 750, 0, 0).finish()
  const hdmx = new FontBytes()
    .word(0, 2)
    .long(8)
    .byte(10, 9, 20, 17)
    .append(magnitude([0, 1, -1, 2, 0, -2]))
    .finish()
  const vdmx = new FontBytes()
    .word(1, 2, 3)
    .byte(0, 1, 1, 1, 0, 2, 1, 1, 0, 0, 0, 0)
    .word(24, 40, 24)
    .word(2, 2048, 1024)
    .append(magnitude([0, 0, 0, 1, 1, -1]))
    .word(1, 2048, 0)
    .append(magnitude([2, -1, 0]))
    .finish()
  const output = decodeMtx(mtx(ctf(glyphs, { 'cvt ': cvt, hhea, hmtx, hdmx, VDMX: vdmx })))!
  expect(output).not.toBeNull()
  expect(table(output, 'cvt ')).toEqual(new FontBytes().word(10, 8, 251, 33019, 33019).finish())
  expect(table(output, 'hdmx')).toEqual(
    new FontBytes()
      .word(0, 2)
      .long(8)
      .byte(10, 9, 5, 9, 7, 0, 0, 0, 20, 17, 12, 15, 13, 0, 0, 0)
      .finish(),
  )
  expect(table(output, 'VDMX')).toEqual(
    new FontBytes()
      .word(1, 2, 3)
      .byte(0, 1, 1, 1, 0, 2, 1, 1, 0, 0, 0, 0)
      .word(24, 40, 24)
      .word(2)
      .byte(8, 10)
      .word(8, 8, -4, 10, 11, -6)
      .word(1)
      .byte(10, 10)
      .word(10, 9, 0)
      .finish(),
  )
})

it('MTX decodes all coordinate triplet ranges and preserves explicit bounding boxes', () => {
  const glyphs: Uint8Array[] = []
  const expected: [number, number][] = []
  for (let flag = 0; flag < 128; flag++) {
    let x: number
    let y: number
    const coords = new FontBytes()
    if (flag < 10) {
      x = 0
      y = 256 * Math.floor(flag / 2) + 7
      coords.byte(7)
    } else if (flag < 20) {
      x = 256 * Math.floor((flag - 10) / 2) + 7
      y = 0
      coords.byte(7)
    } else if (flag < 84) {
      x = 1 + ((flag - 20) & 48) + 7
      y = 1 + (((flag - 20) & 12) << 2) + 9
      coords.byte(0x79)
    } else if (flag < 120) {
      x = 1 + Math.floor((flag - 84) / 12) * 256 + 7
      y = 1 + Math.floor(((flag - 84) % 12) / 4) * 256 + 9
      coords.byte(7, 9)
    } else if (flag < 124) {
      x = 0x123
      y = 0x456
      coords.byte(0x12, 0x34, 0x56)
    } else {
      x = 0x1234
      y = 0x2345
      coords.word(x, y)
    }
    if (!(flag & 1)) x = -x
    if (!(flag & (flag < 10 ? 1 : 2))) y = -y
    expected.push([x || 0, y || 0])
    glyphs.push(
      new FontBytes()
        .word(0x7fff, 1, -20000, -20000, 20000, 20000)
        .compact(0)
        .byte(flag | (flag % 2 ? 128 : 0))
        .append(coords.bytes)
        .compact(0)
        .compact(0)
        .finish(),
    )
  }
  const output = decodeMtx(mtx(ctf(glyphs)))!
  expect(output).not.toBeNull()
  const loca = table(output, 'loca')
  const locations = new DataView(loca.buffer, loca.byteOffset)
  const glyf = table(output, 'glyf')
  const view = new DataView(glyf.buffer, glyf.byteOffset)
  for (let glyph = 0; glyph < 128; glyph++) {
    const offset = locations.getUint32(glyph * 4)
    expect([view.getInt16(offset + 15), view.getInt16(offset + 17)], `triplet ${glyph}`).toEqual(
      expected[glyph],
    )
    expect([2, 4, 6, 8].map((field) => view.getInt16(offset + field))).toEqual([
      -20000, -20000, 20000, 20000,
    ])
    expect(view.getUint8(offset + 14)).toBe(glyph % 2 ? 0 : 1)
  }
})

/** a run-length block of 2^doublings runs of 255 bytes, from a few hundred KB at most */
const runBomb = (doublings: number) =>
  lzcomp(
    [
      240,
      240,
      255,
      65,
      ...Array.from({ length: doublings }, (_, i) => ({ length: 3 * 2 ** i, distance: 1 })),
    ],
    { runLength: true },
  )

/** an MTX file around three already compressed blocks */
function mtxBlocks(blocks: Uint8Array[]): Uint8Array {
  const output = new FontBytes().byte(3)
  const u24 = (value: number) => output.byte(value >> 16, value >> 8, value)
  u24(0xffffff)
  u24(10 + blocks[0]!.length)
  u24(10 + blocks[0]!.length + blocks[1]!.length)
  for (const block of blocks) output.append(block)
  return output.finish()
}

it('MTX rejects malformed headers, invalid CTF tables and excessive expansion', () => {
  // headers: too short, all zero, a version other than 3, block offsets out of order
  expect(decodeMtx(new Uint8Array())).toBeNull()
  expect(decodeMtx(new Uint8Array(10))).toBeNull()
  const simple = new FontBytes().word(1).compact(0).byte(1, 5).compact(0).compact(0).finish()
  const input = mtx(ctf([simple]))
  expect(decodeMtx(Uint8Array.of(2, ...input.subarray(1)))).toBeNull()
  expect(
    decodeMtx(Uint8Array.of(...input.subarray(0, 4), 0, 0, 10, ...input.subarray(7))),
  ).toBeNull()
  // every truncated stream
  for (let length = 0; length < input.length; length++)
    expect(decodeMtx(input.subarray(0, length)), `prefix ${length}`).toBeNull()
  // CTF: cyclic and missing composite references, a table past the font's end, unused
  // push and instruction data
  const composite = (child: number) => new FontBytes().word(-1, 0, 0, 1, 1, 3, child, 0, 0).finish()
  expect(decodeMtx(mtx(ctf([composite(1), composite(0)])))).toBeNull()
  expect(decodeMtx(mtx(ctf([composite(99)])))).toBeNull()
  const corrupted = ctf([simple])
  new DataView(corrupted.buffer).setUint32(20, corrupted.length + 5)
  expect(decodeMtx(mtx(corrupted))).toBeNull()
  expect(decodeMtx(mtx(ctf([simple]), Uint8Array.of(5)))).toBeNull()
  expect(decodeMtx(mtx(ctf([simple]), new Uint8Array(), Uint8Array.of(5)))).toBeNull()
  // expansion: compressed input over 32 MiB, and a run-length block that would
  // expand past 32 MiB from under 400 KB of LZCOMP output
  const huge = new Uint8Array(MTX_MAX_BYTES + 1)
  huge.set(input)
  expect(decodeMtx(huge)).toBeNull()
  expect(decodeMtx(mtxBlocks([runBomb(18), lzcomp([]), lzcomp([])]))).toBeNull()
})

it('LZCOMP rejects truncation, source underflow and output overflow', () => {
  // truncation: an empty block and every prefix of a valid one
  expect(() => decodeLzcomp(new Uint8Array(), 7168 + 64)).toThrow()
  const valid = lzcomp([65, 66, 67, { length: 3, distance: 1 }])
  expect(decodeLzcomp(valid, 0xffffff)).toEqual(Uint8Array.of(65, 66, 67, 65, 66, 67))
  for (let length = 0; length < valid.length; length++)
    expect(() => decodeLzcomp(valid.subarray(0, length), 0xffffff), `prefix ${length}`).toThrow()
  // source underflow: a copy from before the dictionary, a run escape without its count
  // or byte
  expect(() =>
    decodeLzcomp(lzcomp([{ length: 3, distance: 10000 }], { length: 16384 }), 0xffffff),
  ).toThrow()
  for (const tokens of [
    [1, 1],
    [1, 1, 5],
  ]) {
    expect(() => decodeLzcomp(lzcomp(tokens, { runLength: true }), 0xffffff)).toThrow()
  }
  // output overflow: a copy past the declared length, a declared length or run over the
  // caller's limit, and runs expanding past 32 MiB (rejected before any output is written)
  expect(() =>
    decodeLzcomp(lzcomp([{ length: 4, distance: 1 }], { length: 2 }), 0xffffff),
  ).toThrow()
  expect(() => decodeLzcomp(lzcomp([1], { length: 0xffffff }), 0xffffff, 1000)).toThrow()
  expect(() => decodeLzcomp(lzcomp([1, 1, 255, 4], { runLength: true }), 0xffffff, 10)).toThrow()
  expect(decodeLzcomp(runBomb(17), 0xffffff)).toHaveLength(2 ** 17 * 255)
  expect(2 ** 18 * 255).toBeGreaterThan(MTX_MAX_BYTES)
  expect(() => decodeLzcomp(runBomb(18), 0xffffff)).toThrow()
})

it('MTX restores signed push values and chunks programs at the instruction limit', () => {
  const glyph = new FontBytes().word(1).compact(0).byte(1, 0).compact(6).compact(1).finish()
  const pushed = new FontBytes()
    .byte(1, 255, 0, 250, 255, 5, 254, 2, 253)
    .word(-32768)
    .byte(9)
    .finish()
  const output = decodeMtx(mtx(ctf([glyph]), pushed, Uint8Array.of(0x21)))!
  const glyf = table(output, 'glyf')
  const size = new DataView(glyf.buffer, glyf.byteOffset).getUint16(12)
  expect(glyf.subarray(14, 14 + size)).toEqual(
    new FontBytes().byte(0xb1, 1, 250, 0xba).word(-255, 502, -32768).byte(0xb0, 9, 0x21).finish(),
  )
  const many = new FontBytes().word(1).compact(0).byte(1, 0).compact(256).compact(0).finish()
  const manyOutput = decodeMtx(mtx(ctf([many]), new Uint8Array(256)))!
  expect(table(manyOutput, 'glyf').subarray(14, 16)).toEqual(Uint8Array.of(0x40, 255))
  expect(table(manyOutput, 'glyf').subarray(271, 273)).toEqual(Uint8Array.of(0xb0, 0))
  const overflow = new FontBytes().word(1).compact(0).byte(1, 0).compact(1).compact(65535).finish()
  expect(decodeMtx(mtx(ctf([overflow]), Uint8Array.of(3), new Uint8Array(65535)))).toBeNull()
})

it('MTX validates uncompressed auxiliary fallbacks and malformed compressed records', () => {
  const glyphs = [new FontBytes().word(0).finish()]
  const hdmx = new FontBytes().word(0xffff, 1).long(4).byte(10, 5, 5, 0).finish()
  const vdmx = new FontBytes()
    .word(0xfffe, 1, 1)
    .byte(0, 1, 1, 1)
    .word(12, 1)
    .byte(8, 8)
    .word(8, 9, -1)
    .finish()
  const output = decodeMtx(mtx(ctf(glyphs, { hdmx, VDMX: vdmx })))!
  expect(output).not.toBeNull()
  expect(table(output, 'hdmx').slice(2)).toEqual(hdmx.slice(2))
  expect(table(output, 'hdmx').slice(0, 2)).toEqual(Uint8Array.of(0, 0))
  expect(table(output, 'VDMX').slice(2)).toEqual(vdmx.slice(2))
  expect(table(output, 'VDMX').slice(0, 2)).toEqual(Uint8Array.of(0, 1))
  const malformedTables: Record<string, Uint8Array>[] = [
    { hdmx: hdmx.subarray(0, hdmx.length - 1) },
    { VDMX: vdmx.subarray(0, vdmx.length - 1) },
    { 'cvt ': Uint8Array.of(0, 1, 248) },
    { hdmx: Uint8Array.of(0, 0, 0, 1, 255, 255, 255, 252) },
    { VDMX: new FontBytes().word(1, 1, 1).byte(0, 1, 1, 1).word(12, 1, 0, 0).byte(255).finish() },
  ]
  for (const extra of malformedTables) expect(decodeMtx(mtx(ctf(glyphs, extra)))).toBeNull()
})

it('MTX preserves composite transform bytes and restores composite instructions', () => {
  const simple = new FontBytes().word(1).compact(0).byte(1, 0).compact(0).compact(0).finish()
  const components = new FontBytes()
    .word(0x002b, 0, 0, 0, 0x4000)
    .word(0x0162, 0)
    .byte(2, 3)
    .word(0x2000, 0x3000)
    .word(0x0183, 0, 0, 0, 0x4000, 0, 0, 0x4000)
  const composite = new FontBytes()
    .word(-1, -2, -3, 20, 30)
    .append(components.bytes)
    .compact(1)
    .compact(1)
    .finish()
  const output = decodeMtx(mtx(ctf([simple, composite]), Uint8Array.of(4), Uint8Array.of(0x21)))!
  expect(output).not.toBeNull()
  const loca = table(output, 'loca')
  const offset = new DataView(loca.buffer, loca.byteOffset).getUint32(4)
  const glyph = table(output, 'glyf').subarray(offset)
  expect(glyph.subarray(10, 10 + components.bytes.length)).toEqual(components.finish())
  expect(glyph.subarray(10 + components.bytes.length, 15 + components.bytes.length)).toEqual(
    Uint8Array.of(0, 3, 0xb0, 4, 0x21),
  )
})

it('LZCOMP enforces the copy window and consumes only zero bit padding', () => {
  const prefix = Array<number>(7000).fill(97)
  expect(() => decodeLzcomp(lzcomp([...prefix, { length: 3, distance: 8000 }]), 0)).toThrow()
  const padded = lzcomp([65])
  padded[padded.length - 1] |= 1
  expect(() => decodeLzcomp(padded, 0xffffff)).toThrow()
  const garbage = new Uint8Array(lzcomp([65]).length + 1)
  garbage.set(lzcomp([65]))
  expect(() => decodeLzcomp(garbage, 0xffffff)).toThrow()
  expect(decodeLzcomp(lzcomp([]), 0xffffff)).toEqual(new Uint8Array())
  expect(decodeLzcomp(lzcomp([1], { runLength: true }), 0xffffff)).toEqual(new Uint8Array())
})

it('MTX validates versions and ordered block boundaries without mutating subarrays', () => {
  const input = mtx(ctf([new FontBytes().word(0).finish()]))
  for (const version of [0, 1, 2, 4, 255]) {
    const changed = input.slice()
    changed[0] = version
    expect(decodeMtx(changed)).toBeNull()
  }
  for (const [field, value] of [
    [4, 0],
    [4, 10],
    [4, input.length],
    [7, 10],
    [7, input.length],
  ]) {
    const changed = input.slice()
    changed[field] = value >>> 16
    changed[field + 1] = (value >>> 8) & 255
    changed[field + 2] = value & 255
    expect(decodeMtx(changed)).toBeNull()
  }
  const view = new Uint8Array(input.length + 23)
  view.fill(0xaa)
  view.set(input, 11)
  const before = view.slice()
  expect(decodeMtx(view.subarray(11, 11 + input.length))).toEqual(decodeMtx(input))
  expect(view).toEqual(before)
})

it('MTX bounds contour counts and forbids invalid or nested hop references', () => {
  const zeroContour = new FontBytes().word(2).compact(0).compact(0).finish()
  expect(decodeMtx(mtx(ctf([zeroContour])))).toBeNull()
  const tooManyPoints = new FontBytes().word(2).compact(65535).compact(1).finish()
  expect(decodeMtx(mtx(ctf([tooManyPoints])))).toBeNull()
  const glyph = (count: number) =>
    new FontBytes().word(1).compact(0).byte(1, 0).compact(count).compact(0).finish()
  expect(decodeMtx(mtx(ctf([glyph(3)]), Uint8Array.of(251, 1)))).toBeNull()
  expect(decodeMtx(mtx(ctf([glyph(4)]), Uint8Array.of(7, 9, 251, 1)))).toBeNull()
  expect(decodeMtx(mtx(ctf([glyph(5)]), Uint8Array.of(7, 9, 251, 251, 1)))).toBeNull()
})

it('MTX reads compact integer markers and rejects truncated values', () => {
  const unsigned = new MtxReader(
    Uint8Array.of(252, 255, 0, 255, 255, 254, 0, 254, 255, 253, 255, 255),
  )
  expect(Array.from({ length: 6 }, () => unsigned.ushort255())).toEqual([
    252, 253, 508, 506, 761, 65535,
  ])
  const signed = new MtxReader(Uint8Array.of(249, 255, 0, 254, 255, 250, 255, 0, 253, 128, 0))
  expect(Array.from({ length: 5 }, () => signed.short255())).toEqual([249, 250, 755, -250, -32768])
  for (const bytes of [[253], [253, 0], [254], [255]]) {
    expect(() => new MtxReader(Uint8Array.from(bytes)).ushort255()).toThrow()
    expect(() => new MtxReader(Uint8Array.from(bytes)).short255()).toThrow()
  }
})

it('MTX accepts full-byte cvt deltas across overlapping compact ranges', () => {
  const cvt = new FontBytes().word(3).byte(248, 255, 239, 255, 255, 255).finish()
  const output = decodeMtx(mtx(ctf([new FontBytes().word(0).finish()], { 'cvt ': cvt })))!
  expect(output).not.toBeNull()
  expect(table(output, 'cvt ')).toEqual(new FontBytes().word(493, 238, 2397).finish())
})

it('MTX preserves explicit bounding boxes on zero-contour glyphs', () => {
  const empty = new FontBytes().word(0).finish()
  const explicit = new FontBytes().word(0x7fff, 0, -10, -20, 30, 40).finish()
  const output = decodeMtx(mtx(ctf([empty, explicit, empty])))!
  expect(output).not.toBeNull()
  expect(table(output, 'glyf')).toEqual(new FontBytes().word(0, -10, -20, 30, 40).finish())
  expect(table(output, 'loca')).toEqual(new FontBytes().long(0).long(0).long(10).long(10).finish())
  expect(sum32(output)).toBe(0xb1b0afba)
})

it('MTX accepts the maximum actual contour count after an explicit-box marker', () => {
  const contours = 32767
  const glyph = new FontBytes().word(0x7fff, contours, 0, 0, 0, 0).compact(0)
  glyph.append(new Uint8Array(contours - 1).fill(1))
  glyph.append(new Uint8Array(contours).fill(1))
  glyph.append(new Uint8Array(contours))
  glyph.compact(0).compact(0)
  const output = decodeMtx(mtx(ctf([glyph.finish()])))!
  expect(output).not.toBeNull()
  const glyf = table(output, 'glyf')
  const view = new DataView(glyf.buffer, glyf.byteOffset)
  expect(view.getInt16(0)).toBe(contours)
  expect(view.getUint16(10 + (contours - 1) * 2)).toBe(contours - 1)
  expect(sum32(output)).toBe(0xb1b0afba)
})
