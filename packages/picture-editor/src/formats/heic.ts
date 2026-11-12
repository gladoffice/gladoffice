// SPDX-License-Identifier: Apache-2.0
// HEIC in (docs/spec/picture-editor.md, Formats): our own reader of the HEIF container
// (ISO/IEC 23008-12) hands the picture's HEVC tiles to the browser's own video decoder
// (WebCodecs), so no HEVC decoder ships with GladOffice. Safari opens HEIC as an image and
// never comes here; where the browser has no HEVC decoder, `HeicUnsupported` is thrown.

class HeicUnsupported extends Error {
  constructor() {
    super('this browser has no HEVC decoder')
    this.name = 'HeicUnsupported'
  }
}

interface HeifImage {
  /** the picture's size before rotation, after the clean-aperture crop (clap) */
  width: number
  height: number
  /** where the crop starts in the decoded tiles */
  left: number
  top: number
  /** the WebCodecs codec string and its decoder configuration (the hvcC record) */
  codec: string
  description: Uint8Array
  /** HEVC tiles, row by row, as length-prefixed NAL units */
  tiles: Uint8Array[]
  columns: number
  /** quarter turns counter-clockwise (irot) */
  turns: number
  /** mirror axis (imir): 0 flips left and right, 1 top and bottom */
  mirror: 0 | 1 | null
}

interface Box {
  type: string
  /** the payload: after the header */
  start: number
  end: number
}

function boxes(view: DataView, start: number, end: number): Box[] {
  const out: Box[] = []
  let at = start
  while (at + 8 <= end) {
    let size = view.getUint32(at)
    const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + at + 4, 4))
    let header = 8
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    if (size < header || at + size > end) throw new Error('broken HEIF box')
    out.push({ type, start: at + header, end: at + size })
    at += size
  }
  return out
}

const child = (list: Box[], type: string) => list.find((b) => b.type === type)

function codecString(hvcc: Uint8Array): string {
  const space = hvcc[1]! >> 6
  const tier = (hvcc[1]! >> 5) & 1
  const profile = hvcc[1]! & 31
  let compat = ((hvcc[2]! << 24) | (hvcc[3]! << 16) | (hvcc[4]! << 8) | hvcc[5]!) >>> 0
  let reversed = 0
  for (let i = 0; i < 32; i++, compat >>>= 1) reversed = ((reversed << 1) | (compat & 1)) >>> 0
  const constraints = [...hvcc.subarray(6, 12)]
  while (constraints.length && constraints[constraints.length - 1] === 0) constraints.pop()
  return [
    'hvc1',
    `${['', 'A', 'B', 'C'][space]}${profile}`,
    reversed.toString(16).toUpperCase(),
    `${tier ? 'H' : 'L'}${hvcc[12]}`,
    ...constraints.map((b) => b.toString(16).toUpperCase()),
  ].join('.')
}

/** the primary picture of a HEIF file: its tiles and how they make the picture */
export function readHeif(bytes: Uint8Array): HeifImage {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const file = boxes(view, 0, bytes.length)
  const meta = child(file, 'meta')
  if (!meta) throw new Error('not a HEIF picture')
  const parts = boxes(view, meta.start + 4, meta.end)
  const fullVersion = (b: Box) => view.getUint8(b.start)
  // the primary item
  const pitm = child(parts, 'pitm')
  if (!pitm) throw new Error('HEIF without a primary picture')
  const primary = fullVersion(pitm) ? view.getUint32(pitm.start + 4) : view.getUint16(pitm.start + 4)
  // item types
  const types = new Map<number, string>()
  const iinf = child(parts, 'iinf')!
  for (const infe of boxes(view, iinf.start + (fullVersion(iinf) ? 8 : 6), iinf.end)) {
    if (infe.type !== 'infe' || fullVersion(infe) < 2) continue
    const v3 = fullVersion(infe) >= 3
    const id = v3 ? view.getUint32(infe.start + 4) : view.getUint16(infe.start + 4)
    const at = infe.start + (v3 ? 10 : 8)
    types.set(id, String.fromCharCode(...bytes.subarray(at, at + 4)))
  }
  // where each item's bytes are
  const idat = child(parts, 'idat')
  const iloc = child(parts, 'iloc')!
  const locations = new Map<number, Uint8Array>()
  {
    const version = fullVersion(iloc)
    let at = iloc.start + 4
    const sizes = view.getUint16(at)
    at += 2
    const offsetSize = sizes >> 12
    const lengthSize = (sizes >> 8) & 15
    const baseSize = (sizes >> 4) & 15
    const indexSize = version ? sizes & 15 : 0
    const read = (n: number) => {
      const value = n === 8 ? Number(view.getBigUint64(at)) : n === 4 ? view.getUint32(at) : n === 2 ? view.getUint16(at) : 0
      at += n
      return value
    }
    const count = version < 2 ? read(2) : read(4)
    for (let i = 0; i < count; i++) {
      const id = version < 2 ? read(2) : read(4)
      const method = version ? read(2) & 15 : 0
      read(2) // data reference index
      const base = read(baseSize)
      const extents = read(2)
      const chunks: Uint8Array[] = []
      for (let e = 0; e < extents; e++) {
        read(indexSize)
        const offset = base + read(offsetSize)
        const length = read(lengthSize)
        const from = method === 1 && idat ? idat.start + offset : offset
        chunks.push(bytes.subarray(from, from + (length || bytes.length - from)))
      }
      const total = chunks.reduce((n, c) => n + c.length, 0)
      const data = chunks.length === 1 ? chunks[0]! : new Uint8Array(total)
      if (chunks.length !== 1) {
        let o = 0
        for (const c of chunks) data.set(c, (o += c.length) - c.length)
      }
      locations.set(id, data)
    }
  }
  // properties and which items have them
  const iprp = child(parts, 'iprp')!
  const iprpParts = boxes(view, iprp.start, iprp.end)
  const properties = boxes(view, child(iprpParts, 'ipco')!.start, child(iprpParts, 'ipco')!.end)
  const associated = new Map<number, Box[]>()
  for (const ipma of iprpParts.filter((b) => b.type === 'ipma')) {
    const version = fullVersion(ipma)
    const wide = view.getUint8(ipma.start + 3) & 1
    let at = ipma.start + 4
    const count = view.getUint32(at)
    at += 4
    for (let i = 0; i < count; i++) {
      const id = version < 1 ? view.getUint16(at) : view.getUint32(at)
      at += version < 1 ? 2 : 4
      const n = view.getUint8(at++)
      const list = associated.get(id) ?? []
      for (let k = 0; k < n; k++) {
        const index = wide ? view.getUint16(at) & 0x7fff : view.getUint8(at) & 0x7f
        at += wide ? 2 : 1
        if (index) list.push(properties[index - 1]!)
      }
      associated.set(id, list)
    }
  }
  const property = (id: number, type: string) => associated.get(id)?.find((b) => b.type === type)
  // a grid's tiles (dimg references, in order)
  let tiles = [primary]
  let columns = 1
  let width = 0
  let height = 0
  if (types.get(primary) === 'grid') {
    const iref = child(parts, 'iref')!
    const wideIds = fullVersion(iref) > 0
    for (const ref of boxes(view, iref.start + 4, iref.end)) {
      let at = ref.start
      const id = wideIds ? view.getUint32(at) : view.getUint16(at)
      at += wideIds ? 4 : 2
      if (ref.type !== 'dimg' || id !== primary) continue
      const count = view.getUint16(at)
      at += 2
      tiles = []
      for (let i = 0; i < count; i++, at += wideIds ? 4 : 2)
        tiles.push(wideIds ? view.getUint32(at) : view.getUint16(at))
    }
    const grid = locations.get(primary)!
    const g = new DataView(grid.buffer, grid.byteOffset, grid.byteLength)
    columns = g.getUint8(3) + 1
    const wide = g.getUint8(1) & 1
    width = wide ? g.getUint32(4) : g.getUint16(4)
    height = wide ? g.getUint32(8) : g.getUint16(6)
  } else if (types.get(primary) !== 'hvc1') throw new Error('this HEIF picture is not HEVC')
  const ispe = property(primary, 'ispe')
  if (ispe) {
    width = view.getUint32(ispe.start + 4)
    height = view.getUint32(ispe.start + 8)
  }
  // the clean aperture: a centred crop, as fractions (ISO/IEC 14496-12, clap)
  let left = 0
  let top = 0
  const clap = property(primary, 'clap')
  if (clap) {
    const ratio = (at: number) => view.getInt32(clap.start + at) / (view.getInt32(clap.start + at + 4) || 1)
    const w = Math.round(ratio(0))
    const h = Math.round(ratio(8))
    left = Math.max(0, Math.round(ratio(16) + (width - 1) / 2 - (w - 1) / 2))
    top = Math.max(0, Math.round(ratio(24) + (height - 1) / 2 - (h - 1) / 2))
    width = w
    height = h
  }
  const hvcc = property(tiles[0]!, 'hvcC')
  if (!hvcc) throw new Error('HEIF tile without a decoder configuration')
  const description = bytes.subarray(hvcc.start, hvcc.end)
  const irot = property(primary, 'irot')
  const imir = property(primary, 'imir')
  return {
    width,
    height,
    left,
    top,
    codec: codecString(description),
    description,
    tiles: tiles.map((id) => locations.get(id) ?? new Uint8Array()),
    columns,
    turns: irot ? view.getUint8(irot.start) & 3 : 0,
    mirror: imir ? ((view.getUint8(imir.start) & 1) as 0 | 1) : null,
  }
}

/**
 * The EXIF orientation (1–8, formats/orient.ts) of a HEIF picture's transforms: `turns`
 * quarter turns counter-clockwise (irot), then the mirror (imir; 0 flips left and right, 1
 * top and bottom), the order ISO/IEC 23008-12 applies them in, after the clean aperture.
 */
export function heifOrientation(turns: number, mirror: 0 | 1 | null): number {
  const table = [
    [1, 2, 4],
    [8, 7, 5],
    [3, 4, 2],
    [6, 5, 7],
  ]
  return table[turns & 3]![mirror === null ? 0 : mirror + 1]!
}

/**
 * A HEIC picture drawn on a canvas, its tiles put together and cropped (clap), with the EXIF
 * orientation its irot and imir make, for the caller to turn the pixels once
 */
export async function decodeHeic(bytes: Uint8Array): Promise<{ canvas: OffscreenCanvas; orientation: number }> {
  const image = readHeif(bytes)
  const config = { codec: image.codec, description: image.description, optimizeForLatency: true }
  if (typeof VideoDecoder === 'undefined' || !(await VideoDecoder.isConfigSupported(config)).supported)
    throw new HeicUnsupported()
  const frames: VideoFrame[] = []
  let failure: unknown = null
  const decoder = new VideoDecoder({
    output: (frame) => frames.push(frame),
    error: (error) => (failure = error),
  })
  decoder.configure(config)
  image.tiles.forEach((data, i) =>
    decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: i, data })),
  )
  await decoder.flush()
  decoder.close()
  if (failure || frames.length !== image.tiles.length) {
    for (const frame of frames) frame.close()
    throw failure instanceof Error ? failure : new Error('the HEIC picture did not decode')
  }
  const plain = new OffscreenCanvas(image.width, image.height)
  const ctx = plain.getContext('2d')!
  let x = -image.left
  let y = -image.top
  frames.sort((a, b) => a.timestamp - b.timestamp)
  for (const [i, frame] of frames.entries()) {
    ctx.drawImage(frame, x, y)
    x += frame.displayWidth
    if ((i + 1) % image.columns === 0) {
      x = -image.left
      y += frame.displayHeight
    }
    frame.close()
  }
  return { canvas: plain, orientation: heifOrientation(image.turns, image.mirror) }
}
