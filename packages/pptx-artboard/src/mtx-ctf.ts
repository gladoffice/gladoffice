// SPDX-License-Identifier: Apache-2.0
import { MTX_MAX_BYTES, MtxBits, MtxReader, MtxWriter, requireMtx } from './mtx-binary'

// CTF sections 5–7: https://www.w3.org/submissions/MTX/
// All offsets and values in this module are big endian, unlike EOT framing.
type FontTable = { tag: string; offset: number; data: Uint8Array }

type Glyphs = { glyf: Uint8Array; loca: Uint8Array; maxInstructions: number }

function glyphProgram(glyph: MtxReader, push: MtxReader, code: MtxReader): Uint8Array {
  const pushCount = glyph.ushort255()
  const codeSize = glyph.ushort255()
  const values: number[] = []
  while (values.length < pushCount) {
    requireMtx(push.remaining > 0)
    const next = push.bytes[push.position]
    if (next === 251 || next === 252) {
      push.u8()
      const count = next === 251 ? 3 : 5
      requireMtx(values.length >= 2 && values.length + count <= pushCount)
      const repeated = values[values.length - 2]
      values.push(repeated, push.short255(), repeated)
      if (count === 5) values.push(push.short255(), repeated)
    } else values.push(push.short255())
  }
  const program = new MtxWriter()
  for (let offset = 0; offset < values.length;) {
    const word = values[offset] < 0 || values[offset] > 255
    let end = offset + 1
    while (
      end < values.length &&
      end - offset < 255 &&
      (values[end] < 0 || values[end] > 255) === word
    )
      end++
    const count = end - offset
    if (count <= 8) program.u8((word ? 0xb8 : 0xb0) + count - 1)
    else {
      program.u8(word ? 0x41 : 0x40)
      program.u8(count)
    }
    while (offset < end) {
      if (word) program.i16(values[offset++])
      else program.u8(values[offset++])
    }
    requireMtx(program.length <= 0xffff)
  }
  requireMtx(program.length + codeSize <= 0xffff)
  program.append(code.take(codeSize))
  return program.finish()
}

function triplet(flag: number, input: MtxReader): [number, number] {
  const type = flag & 127
  let x = 0
  let y = 0
  if (type < 10) y = Math.floor(type / 2) * 256 + input.u8()
  else if (type < 20) x = Math.floor((type - 10) / 2) * 256 + input.u8()
  else if (type < 84) {
    const offsets = Math.floor((type - 20) / 4)
    const packed = input.u8()
    x = 1 + Math.floor(offsets / 4) * 16 + (packed >>> 4)
    y = 1 + (offsets % 4) * 16 + (packed & 15)
  } else if (type < 120) {
    const offsets = Math.floor((type - 84) / 4)
    x = 1 + Math.floor(offsets / 3) * 256 + input.u8()
    y = 1 + (offsets % 3) * 256 + input.u8()
  } else if (type < 124) {
    const packed = input.u16()
    x = packed >>> 4
    y = (packed & 15) * 256 + input.u8()
  } else {
    x = input.u16()
    y = input.u16()
  }
  if (!(type & 1)) x = -x
  if (!(type & (type < 10 ? 1 : 2))) y = -y
  // The specification's coordinates are SHORTs, including the 16-bit magnitude case.
  const signed = (value: number) => ((value + 0x8000) & 0xffff) - 0x8000
  return [signed(x), signed(y)]
}

function checkCompositeGraph(components: number[][]): void {
  const state = new Uint8Array(components.length)
  for (let start = 0; start < components.length; start++) {
    if (state[start]) continue
    const stack: { glyph: number; next: number }[] = [{ glyph: start, next: 0 }]
    state[start] = 1
    while (stack.length) {
      const top = stack[stack.length - 1]
      if (top.next === components[top.glyph].length) {
        state[top.glyph] = 2
        stack.pop()
      } else {
        const child = components[top.glyph][top.next++]
        requireMtx(state[child] !== 1)
        if (!state[child]) {
          state[child] = 1
          stack.push({ glyph: child, next: 0 })
        }
      }
    }
  }
}

function decodeGlyphs(
  bytes: Uint8Array,
  glyphCount: number,
  pushBytes: Uint8Array,
  codeBytes: Uint8Array,
): Glyphs {
  const input = new MtxReader(bytes)
  const push = new MtxReader(pushBytes)
  const code = new MtxReader(codeBytes)
  const glyf = new MtxWriter()
  const loca = new MtxWriter()
  const components = Array.from({ length: glyphCount }, () => [] as number[])
  let maxInstructions = 0
  for (let glyph = 0; glyph < glyphCount; glyph++) {
    loca.u32(glyf.length)
    let contours = input.i16()
    let bbox: number[] | undefined
    if (contours === 0x7fff) {
      contours = input.i16()
      requireMtx(contours >= 0 && contours < 0x7fff)
      bbox = Array.from({ length: 4 }, () => input.i16())
    } else if (contours < 0) {
      requireMtx(contours === -1)
      bbox = Array.from({ length: 4 }, () => input.i16())
    }
    // Bare empty records have no glyph bytes; an explicit box still carries metrics.
    if (contours === 0) {
      if (bbox) {
        glyf.i16(0)
        for (const value of bbox) glyf.i16(value)
      }
      continue
    }
    if (contours < 0) {
      glyf.i16(-1)
      for (const value of bbox!) glyf.i16(value)
      let flags: number
      let hasInstructions = false
      do {
        const start = input.position
        flags = input.u16()
        const component = input.u16()
        requireMtx(component < glyphCount && component !== glyph)
        components[glyph].push(component)
        const scale = flags & (8 | 64 | 128)
        requireMtx(scale === 0 || scale === 8 || scale === 64 || scale === 128)
        input.take(
          (flags & 1 ? 4 : 2) + (scale === 8 ? 2 : scale === 64 ? 4 : scale === 128 ? 8 : 0),
        )
        glyf.append(input.bytes.subarray(start, input.position))
        hasInstructions ||= (flags & 256) !== 0
      } while (flags & 32)
      if (hasInstructions) {
        const program = glyphProgram(input, push, code)
        maxInstructions = Math.max(maxInstructions, program.length)
        glyf.u16(program.length)
        glyf.append(program)
      }
    } else {
      const ends = new Uint16Array(contours)
      let points = 0
      for (let contour = 0; contour < contours; contour++) {
        const delta = input.ushort255()
        requireMtx(contour === 0 || delta > 0)
        points += delta + (contour === 0 ? 1 : 0)
        requireMtx(points <= 0xffff)
        ends[contour] = points - 1
      }
      const flags = input.take(points)
      const xs = new Int16Array(points)
      const ys = new Int16Array(points)
      let x = 0
      let y = 0
      let xMin = Infinity
      let yMin = Infinity
      let xMax = -Infinity
      let yMax = -Infinity
      for (let point = 0; point < points; point++) {
        const [dx, dy] = triplet(flags[point], input)
        xs[point] = dx
        ys[point] = dy
        x += dx
        y += dy
        requireMtx(x >= -32768 && x <= 32767 && y >= -32768 && y <= 32767)
        xMin = Math.min(xMin, x)
        yMin = Math.min(yMin, y)
        xMax = Math.max(xMax, x)
        yMax = Math.max(yMax, y)
      }
      const program = glyphProgram(input, push, code)
      maxInstructions = Math.max(maxInstructions, program.length)
      glyf.i16(contours)
      for (const value of bbox ?? [xMin, yMin, xMax, yMax]) glyf.i16(value)
      for (const end of ends) glyf.u16(end)
      glyf.u16(program.length)
      glyf.append(program)
      // Straight 16-bit deltas avoid coupling reconstruction to a second compressor.
      for (const flag of flags) glyf.u8(flag & 128 ? 0 : 1)
      for (const dx of xs) glyf.i16(dx)
      for (const dy of ys) glyf.i16(dy)
    }
    glyf.align(2)
  }
  loca.u32(glyf.length)
  requireMtx(input.remaining === 0 && push.remaining === 0 && code.remaining === 0)
  checkCompositeGraph(components)
  return { glyf: glyf.finish(), loca: loca.finish(), maxInstructions }
}

function decodeCvt(bytes: Uint8Array): Uint8Array {
  const input = new MtxReader(bytes)
  const count = input.u16()
  const output = new MtxWriter()
  let value = 0
  for (let i = 0; i < count; i++) {
    const code = input.u8()
    let delta: number
    if (code < 238) delta = code
    else if (code === 238) delta = input.i16()
    else {
      const low = input.u8()
      delta = code >= 248 ? 238 * (code - 247) + low : -(238 * (code - 239) + low)
    }
    value = (value + delta) & 0xffff
    output.u16(value)
  }
  requireMtx(input.remaining === 0)
  return output.finish()
}

function decodeHdmx(
  bytes: Uint8Array,
  tables: Map<string, Uint8Array>,
  glyphs: number,
): Uint8Array {
  const input = new MtxReader(bytes)
  const version = input.u16()
  if (version === 0xffff) {
    const records = input.u16()
    const recordSize = input.u32()
    requireMtx(records <= 0x7fff && recordSize >= glyphs + 2 && recordSize % 4 === 0)
    requireMtx(records * recordSize === input.remaining)
    const result = bytes.slice()
    new DataView(result.buffer).setUint16(0, 0)
    return result
  }
  requireMtx(version === 0)
  const records = input.u16()
  const recordSize = input.u32()
  requireMtx(records <= 0x7fff && recordSize >= glyphs + 2 && recordSize % 4 === 0)
  requireMtx(records * recordSize <= MTX_MAX_BYTES - 8)
  const sizes = input.take(records * 2)
  const head = tables.get('head')!
  const hhea = tables.get('hhea')
  const hmtx = tables.get('hmtx')
  requireMtx(!!hhea && hhea.length >= 36 && !!hmtx)
  const metrics = new DataView(hhea.buffer, hhea.byteOffset, hhea.byteLength).getUint16(34)
  const em = new DataView(head.buffer, head.byteOffset, head.byteLength).getUint16(18)
  requireMtx(em >= 16 && em <= 16384 && metrics > 0 && metrics <= glyphs)
  requireMtx(hmtx.length >= metrics * 4 + (glyphs - metrics) * 2)
  const widths = new DataView(hmtx.buffer, hmtx.byteOffset, hmtx.byteLength)
  const bits = new MtxBits(input.take(input.remaining), true)
  const output = new MtxWriter()
  output.u16(0)
  output.u16(records)
  output.u32(recordSize)
  for (let record = 0; record < records; record++) {
    const recordEnd = output.length + recordSize
    const ppem = sizes[record * 2]
    output.u8(ppem)
    output.u8(sizes[record * 2 + 1])
    for (let glyph = 0; glyph < glyphs; glyph++) {
      const advance = widths.getUint16(Math.min(glyph, metrics - 1) * 4)
      const fixed = Math.floor((64 * ppem * advance + Math.floor(em / 2)) / em)
      const predicted = Math.floor((fixed + 32) / 64)
      output.u8(predicted + bits.magnitude())
    }
    while (output.length < recordEnd) output.u8(0)
  }
  bits.finish()
  return output.finish()
}

function validateVdmx(bytes: Uint8Array): void {
  const input = new MtxReader(bytes)
  requireMtx(input.u16() <= 1)
  const groups = input.u16()
  const ratios = input.u16()
  requireMtx(groups > 0 && ratios > 0)
  input.take(ratios * 4)
  const offsets = [...new Set(Array.from({ length: ratios }, () => input.u16()))].sort(
    (a, b) => a - b,
  )
  requireMtx(offsets.length === groups && offsets[0] >= input.position)
  for (let group = 0; group < groups; group++) {
    const end = offsets[group + 1] ?? bytes.length
    requireMtx(offsets[group] <= bytes.length - 4)
    input.position = offsets[group]
    const count = input.u16()
    const startSize = input.u8()
    const endSize = input.u8()
    requireMtx(count > 0 && count * 6 <= end - input.position)
    let previous = -1
    for (let record = 0; record < count; record++) {
      const size = input.u16()
      const max = input.i16()
      const min = input.i16()
      requireMtx(size > previous && min <= max)
      if (record === 0) requireMtx(startSize === (size & 255))
      if (record === count - 1) requireMtx(endSize === (size & 255))
      previous = size
    }
  }
}

function decodeVdmx(bytes: Uint8Array): Uint8Array {
  const input = new MtxReader(bytes)
  const version = input.u16()
  if (version === 0xffff || version === 0xfffe) {
    const result = bytes.slice()
    new DataView(result.buffer).setUint16(0, 0xffff - version)
    validateVdmx(result)
    return result
  }
  requireMtx(version <= 1)
  const groups = input.u16()
  const ratios = input.u16()
  requireMtx(groups > 0 && ratios > 0)
  const ratioData = input.take(ratios * 4)
  const offsets = Array.from({ length: ratios }, () => input.u16())
  const originalOffsets = [...new Set(offsets)].sort((a, b) => a - b)
  requireMtx(originalOffsets.length === groups && offsets[0] === originalOffsets[0])
  requireMtx(offsets[0] >= input.position && offsets[0] < bytes.length)
  input.position = offsets[0]
  const headerSize = 6 + ratios * 6
  const output = new MtxWriter()
  const relocated = new Map<number, number>()
  for (let group = 0; group < groups; group++) {
    // CTF retains the original, expanded-table offsets. Only offset[0] locates input.
    relocated.set(originalOffsets[group], headerSize + output.length)
    const count = input.u16()
    requireMtx(count > 0)
    if (group + 1 < groups)
      requireMtx(originalOffsets[group] + 4 + count * 6 <= originalOffsets[group + 1])
    const yMaxMultiplier = input.i16()
    const yMinMultiplier = input.i16()
    const bits = new MtxBits(input.bytes.subarray(input.position), true)
    const records = new MtxWriter()
    let first = 0
    let last = 0
    let predictedSize = 8
    for (let i = 0; i < count; i++) {
      const size = predictedSize + bits.magnitude()
      const yMax = Math.trunc((size * yMaxMultiplier + 1024) / 2048) + bits.magnitude()
      const yMin = -Math.trunc((size * yMinMultiplier + 1024) / 2048) + bits.magnitude()
      requireMtx(size >= 0 && size <= 0xffff && (i === 0 || size > last) && yMin <= yMax)
      if (i === 0) first = size
      last = size
      records.u16(size)
      records.i16(yMax)
      records.i16(yMin)
      predictedSize = size + 1
    }
    input.position += Math.ceil(bits.position / 8)
    output.u16(count)
    output.u8(first & 255)
    output.u8(last & 255)
    output.append(records.finish())
  }
  requireMtx(input.remaining === 0)
  const header = new MtxWriter()
  header.u16(version)
  header.u16(groups)
  header.u16(ratios)
  header.append(ratioData)
  for (const offset of offsets) {
    const mapped = relocated.get(offset)
    requireMtx(mapped !== undefined)
    header.u16(mapped)
  }
  header.append(output.finish())
  return header.finish()
}

function checksum(bytes: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < bytes.length; i += 4) {
    sum =
      (sum +
        (bytes[i] ?? 0) * 0x1000000 +
        (bytes[i + 1] ?? 0) * 0x10000 +
        (bytes[i + 2] ?? 0) * 256 +
        (bytes[i + 3] ?? 0)) >>>
      0
  }
  return sum
}

function rebuildSfnt(tables: Map<string, Uint8Array>): Uint8Array {
  const entries = [...tables].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const header = new MtxWriter()
  header.u32(0x10000)
  header.u16(entries.length)
  const selector = Math.floor(Math.log2(entries.length))
  const searchRange = 16 * 2 ** selector
  header.u16(searchRange)
  header.u16(selector)
  header.u16(entries.length * 16 - searchRange)
  const directorySize = 12 + entries.length * 16
  const output = new MtxWriter()
  let headOffset = 0
  for (const [tag, bytes] of entries) {
    const offset = directorySize + output.length
    requireMtx(bytes.length <= MTX_MAX_BYTES - offset)
    if (tag === 'head') headOffset = offset
    for (const character of tag) header.u8(character.charCodeAt(0))
    header.u32(checksum(bytes))
    header.u32(offset)
    header.u32(bytes.length)
    output.append(bytes)
    output.align(4)
  }
  header.append(output.finish())
  const result = header.finish()
  new DataView(result.buffer).setUint32(headOffset + 8, (0xb1b0afba - checksum(result)) >>> 0)
  return result
}

/** Expand the three CTF blocks into a standalone TrueType sfnt. */
export function decodeCtf(font: Uint8Array, push: Uint8Array, code: Uint8Array): Uint8Array {
  requireMtx(font.length + push.length + code.length <= MTX_MAX_BYTES)
  const input = new MtxReader(font)
  requireMtx(input.u32() === 0x10000)
  const count = input.u16()
  requireMtx(count > 0 && count < 4096 && count * 16 <= input.remaining - 6)
  input.take(6)
  const directoryEnd = 12 + count * 16
  const entries: FontTable[] = []
  const tables = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    const tagBytes = input.take(4)
    requireMtx(tagBytes.every((byte) => byte >= 32 && byte <= 126))
    const tag = String.fromCharCode(...tagBytes)
    requireMtx(!tables.has(tag))
    input.u32()
    const offset = input.u32()
    const length = input.u32()
    if (tag === 'loca') requireMtx(offset === 0 && length === 0)
    else
      requireMtx(
        offset >= directoryEnd &&
          offset % 4 === 0 &&
          offset <= font.length &&
          length <= font.length - offset,
      )
    const data = font.subarray(offset, offset + length)
    entries.push({ tag, offset, data })
    tables.set(tag, data)
  }
  const occupied = entries
    .filter((entry) => entry.data.length > 0)
    .sort((a, b) => a.offset - b.offset)
  for (let i = 1; i < occupied.length; i++) {
    requireMtx(occupied[i - 1].offset + occupied[i - 1].data.length <= occupied[i].offset)
  }
  const originalHead = tables.get('head')
  const originalMaxp = tables.get('maxp')
  const originalGlyf = tables.get('glyf')
  requireMtx(
    !!originalHead &&
      originalHead.length >= 54 &&
      !!originalMaxp &&
      originalMaxp.length >= 32 &&
      !!originalGlyf &&
      tables.has('loca'),
  )
  const head = originalHead.slice()
  const headView = new DataView(head.buffer)
  requireMtx(headView.getUint32(12) === 0x5f0f3cf5)
  const maxp = originalMaxp.slice()
  const maxpView = new DataView(maxp.buffer)
  requireMtx(maxpView.getUint32(0) === 0x10000)
  const glyphCount = maxpView.getUint16(4)
  requireMtx(glyphCount > 0 && glyphCount * 2 <= originalGlyf.length)
  const glyphs = decodeGlyphs(originalGlyf, glyphCount, push, code)
  headView.setUint32(8, 0)
  headView.setInt16(50, 1)
  maxpView.setUint16(26, Math.max(maxpView.getUint16(26), glyphs.maxInstructions))
  tables.set('head', head)
  tables.set('maxp', maxp)
  tables.set('glyf', glyphs.glyf)
  tables.set('loca', glyphs.loca)
  const cvt = tables.get('cvt ')
  if (cvt) tables.set('cvt ', decodeCvt(cvt))
  const hdmx = tables.get('hdmx')
  if (hdmx) tables.set('hdmx', decodeHdmx(hdmx, tables, glyphCount))
  const vdmx = tables.get('VDMX')
  if (vdmx) tables.set('VDMX', decodeVdmx(vdmx))
  return rebuildSfnt(tables)
}
