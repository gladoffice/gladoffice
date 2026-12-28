// SPDX-License-Identifier: Apache-2.0
// Independent checks of the viewers', Image's and Audio's outputs (the conversion matrix,
// viewers section; e2e/web/conversion-matrix/viewers.ts). Each reads the file in Node with
// a few lines of its own, never with the app's code: picture headers, font tables, 3D
// triangle counts, e-book and office packages, PDF pages and text (pdf.js). Sound and video
// are decoded by the browser (`mediaInfo`), as no decoder ships with the tests.
import { expect, type Page } from '@playwright/test'
import { inflateSync } from 'node:zlib'
import { strFromU8, unzipSync } from 'fflate'

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length))
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

type PictureFormat =
  'png' | 'jpeg' | 'gif' | 'bmp' | 'webp' | 'tiff' | 'ico' | 'avif' | 'psd' | 'tga'

/** A picture's format by its first bytes, and its size (an icon: every size it holds). */
export function pictureInfo(bytes: Uint8Array): {
  format: PictureFormat
  width: number
  height: number
  sizes?: number[]
  frames?: number
} {
  const v = view(bytes)
  if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG')
    return { format: 'png', width: v.getUint32(16), height: v.getUint32(20) }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    for (let at = 2; at + 9 < bytes.length;) {
      const marker = bytes[at + 1]!
      const length = v.getUint16(at + 2)
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { format: 'jpeg', height: v.getUint16(at + 5), width: v.getUint16(at + 7) }
      at += 2 + length
    }
    throw new Error('a JPEG without a frame header')
  }
  if (ascii(bytes, 0, 3) === 'GIF')
    return {
      format: 'gif',
      width: v.getUint16(6, true),
      height: v.getUint16(8, true),
      frames: gifFrames(bytes),
    }
  if (ascii(bytes, 0, 2) === 'BM')
    return { format: 'bmp', width: v.getInt32(18, true), height: Math.abs(v.getInt32(22, true)) }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const chunk = ascii(bytes, 12, 4)
    if (chunk === 'VP8X')
      return {
        format: 'webp',
        width: 1 + (v.getUint32(24, true) & 0xffffff),
        height: 1 + (v.getUint32(27, true) & 0xffffff),
      }
    if (chunk === 'VP8L') {
      const bits = v.getUint32(21, true)
      return { format: 'webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) }
    }
    return {
      format: 'webp',
      width: v.getUint16(26, true) & 0x3fff,
      height: v.getUint16(28, true) & 0x3fff,
    }
  }
  if (ascii(bytes, 0, 4) === 'II*\0' || ascii(bytes, 0, 4) === 'MM\0*') {
    const le = bytes[0] === 0x49
    const ifd = v.getUint32(4, le)
    const tags: Record<number, number> = {}
    for (let i = 0; i < v.getUint16(ifd, le); i++) {
      const at = ifd + 2 + i * 12
      const type = v.getUint16(at + 2, le)
      tags[v.getUint16(at, le)] = type === 3 ? v.getUint16(at + 8, le) : v.getUint32(at + 8, le)
    }
    return { format: 'tiff', width: tags[256]!, height: tags[257]! }
  }
  if (v.getUint32(0, true) === 0x00010000) {
    const sizes = Array.from({ length: v.getUint16(4, true) }, (_, i) => bytes[6 + i * 16] || 256)
    return { format: 'ico', width: Math.max(...sizes), height: Math.max(...sizes), sizes }
  }
  if (ascii(bytes, 4, 8) === 'ftypavif' || ascii(bytes, 4, 8) === 'ftypavis') {
    const at = Buffer.from(bytes).indexOf('ispe')
    return { format: 'avif', width: v.getUint32(at + 8), height: v.getUint32(at + 12) }
  }
  if (ascii(bytes, 0, 4) === '8BPS')
    return { format: 'psd', height: v.getUint32(14), width: v.getUint32(18) }
  // TGA has no magic: an uncompressed or RLE true-colour header
  if ([2, 10].includes(bytes[2]!) && [24, 32].includes(bytes[16]!))
    return { format: 'tga', width: v.getUint16(12, true), height: v.getUint16(14, true) }
  throw new Error(`not a picture this check reads (${ascii(bytes, 0, 8)})`)
}

/** Whether a PNG holds any picture: its pixel bytes are not all zero (blank, transparent). */
export function pngHasContent(bytes: Uint8Array): boolean {
  const v = view(bytes)
  const idat: Uint8Array[] = []
  for (let at = 8; at + 8 <= bytes.length; at += 12 + v.getUint32(at))
    if (ascii(bytes, at + 4, 4) === 'IDAT')
      idat.push(bytes.subarray(at + 8, at + 8 + v.getUint32(at)))
  const rows = inflateSync(Buffer.concat(idat))
  const width = v.getUint32(16)
  const stride = rows.length / v.getUint32(20)
  // skip each row's filter byte; Sub/Up/Paeth of an all-zero picture stay zero
  for (let at = 0; at < rows.length; at++) if (at % stride !== 0 && rows[at]) return width > 0
  return false
}

/** the image descriptors of a GIF, walking its blocks */
function gifFrames(bytes: Uint8Array): number {
  let at = 13
  if (bytes[10]! & 0x80) at += 3 << ((bytes[10]! & 7) + 1)
  let frames = 0
  const skipBlocks = () => {
    while (bytes[at]) at += bytes[at]! + 1
    at += 1
  }
  while (at < bytes.length) {
    const block = bytes[at]
    if (block === 0x3b) break
    if (block === 0x21) {
      at += 2
      skipBlocks()
    } else if (block === 0x2c) {
      frames++
      const flags = bytes[at + 9]!
      at += 10
      if (flags & 0x80) at += 3 << ((flags & 7) + 1)
      at += 1
      skipBlocks()
    } else break
  }
  return frames
}

/** An sfnt's (TTF/OTF) outline flavour, tables and glyph count; a WOFF2's table count. */
export function fontInfo(bytes: Uint8Array): {
  flavor: 'ttf' | 'otf' | 'woff2'
  tables: string[]
  glyphs?: number
} {
  const v = view(bytes)
  const tag = ascii(bytes, 0, 4)
  if (tag === 'wOF2') {
    expect(v.getUint32(4)).not.toBe(0x74746366) // not a collection
    return { flavor: 'woff2', tables: Array(v.getUint16(12)).fill('?') }
  }
  expect([0x00010000, 0x4f54544f]).toContain(v.getUint32(0))
  const tables: Record<string, number> = {}
  for (let i = 0; i < v.getUint16(4); i++)
    tables[ascii(bytes, 12 + i * 16, 4)] = v.getUint32(12 + i * 16 + 8)
  return {
    flavor: tag === 'OTTO' ? 'otf' : 'ttf',
    tables: Object.keys(tables),
    glyphs: tables.maxp === undefined ? undefined : v.getUint16(tables.maxp + 4),
  }
}

/** Triangles in an STL (binary or ASCII), an OBJ (faces fanned) or a GLB (indexed or not). */
export function modelTriangles(bytes: Uint8Array, format: 'stl' | 'obj' | 'glb'): number {
  const text = () => new TextDecoder().decode(bytes)
  if (format === 'stl')
    return ascii(bytes, 0, 5) === 'solid' && text().includes('facet')
      ? (text().match(/facet normal/g) ?? []).length
      : view(bytes).getUint32(80, true)
  if (format === 'obj')
    return text()
      .split('\n')
      .filter((line) => line.startsWith('f '))
      .reduce((sum, line) => sum + line.trim().split(/\s+/).length - 3, 0)
  const v = view(bytes)
  expect(v.getUint32(0, true), 'glTF magic').toBe(0x46546c67)
  const json = JSON.parse(
    new TextDecoder().decode(bytes.subarray(20, 20 + v.getUint32(12, true))),
  ) as {
    meshes?: { primitives: { indices?: number; attributes: { POSITION: number } }[] }[]
    accessors: { count: number }[]
  }
  let triangles = 0
  for (const mesh of json.meshes ?? [])
    for (const p of mesh.primitives)
      triangles += json.accessors[p.indices ?? p.attributes.POSITION]!.count / 3
  return triangles
}

/** An EPUB's layout (stored mimetype first, container, package, spine) and its text. */
export function epubInfo(bytes: Uint8Array): {
  title: string
  spine: number
  text: string
  pictures: number
} {
  expect(ascii(bytes, 30, 28), 'mimetype first and stored').toBe('mimetypeapplication/epub+zip')
  const files = unzipSync(bytes)
  const container = strFromU8(files['META-INF/container.xml']!)
  const opfPath = /full-path="([^"]+)"/.exec(container)![1]!
  const opf = strFromU8(files[opfPath]!)
  const dir = opfPath.replace(/[^/]*$/, '')
  const hrefs = Object.fromEntries(
    [...opf.matchAll(/<item\b[^>]*>/g)].map((m) => [
      /id="([^"]+)"/.exec(m[0])![1],
      /href="([^"]+)"/.exec(m[0])![1],
    ]),
  )
  const spine = [...opf.matchAll(/<itemref\b[^>]*idref="([^"]+)"/g)].map((m) => m[1]!)
  const pages = spine.map((id) => {
    const page = files[dir + decodeURI(hrefs[id] ?? '')]
    expect(page, `spine item ${id} is in the book`).toBeDefined()
    return strFromU8(page!)
  })
  return {
    title: /<dc:title[^>]*>([^<]*)/.exec(opf)?.[1] ?? '',
    spine: spine.length,
    text: pages.join('\n').replace(/<[^>]+>/g, ' '),
    pictures: Object.keys(files).filter((n) => /\.(png|jpe?g|gif|webp)$/i.test(n)).length,
  }
}

/** The text of an OOXML package's document, shared strings and inline strings; its schema problems where xmllint runs. */
export async function ooxmlInfo(
  bytes: Uint8Array,
): Promise<{ text: string; rows: number; problems?: string[] }> {
  const files = unzipSync(bytes)
  const parts = Object.entries(files).filter(([n]) =>
    /(document|sharedStrings|sheet\d+)\.xml$/.test(n),
  )
  const xml = parts.map(([, b]) => strFromU8(b)).join('')
  const tool = (await import('../../../tools/ooxml-validate/validate-pptx.mjs')) as {
    xmllintAvailable(): boolean
    validateOoxml(input: Uint8Array): Promise<{ part: string; message: string }[]>
  }
  const problems = tool.xmllintAvailable()
    ? (await tool.validateOoxml(bytes)).map((p) => `${p.part}: ${p.message}`)
    : undefined
  return { text: xml.replace(/<[^>]+>/g, ' '), rows: (xml.match(/<row\b/g) ?? []).length, problems }
}

/** A PDF's page count and text, through pdf.js. */
export async function pdfInfo(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  expect(ascii(bytes, 0, 5)).toBe('%PDF-')
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: bytes.slice(), useSystemFonts: true, verbosity: 0 })
  try {
    const doc = await task.promise
    let text = ''
    for (let i = 1; i <= doc.numPages; i++)
      text +=
        (await (await doc.getPage(i)).getTextContent()).items
          .map((item) => ('str' in item ? item.str : ''))
          .join(' ') + '\n'
    return { pages: doc.numPages, text: text.replace(/\s+/g, ' ') }
  } finally {
    await task.destroy()
  }
}

/** The bit depth of a WAV's PCM. */
export const wavBits = (bytes: Uint8Array) => {
  expect(ascii(bytes, 0, 4) + ascii(bytes, 8, 4)).toBe('RIFFWAVE')
  const at = Buffer.from(bytes).indexOf('fmt ')
  return view(bytes).getUint16(at + 8 + 14, true)
}

/**
 * What the browser reads from a sound or video file: duration, picture size, and whether
 * it has sound. Decoded in the page, since no decoder ships with the tests.
 */
export async function mediaInfo(
  page: Page,
  bytes: Uint8Array,
  type: string,
): Promise<{ duration: number; width: number; height: number; sound: boolean }> {
  return page.evaluate(
    async ({ data, type }) => {
      const blob = new Blob([new Uint8Array(data)], { type })
      if (type.startsWith('audio/')) {
        const context = new OfflineAudioContext(1, 1, 44100)
        const buffer = await context.decodeAudioData(await blob.arrayBuffer())
        return { duration: buffer.duration, width: 0, height: 0, sound: buffer.length > 0 }
      }
      const video = document.createElement('video')
      video.muted = true
      video.src = URL.createObjectURL(blob)
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve
        video.onerror = () => reject(new Error(`the browser cannot read this ${type}`))
      })
      if (!Number.isFinite(video.duration)) {
        video.currentTime = 1e9
        await new Promise((resolve) => (video.ontimeupdate = resolve))
      }
      const counted = video as HTMLVideoElement & {
        webkitAudioDecodedByteCount?: number
        mozHasAudio?: boolean
        audioTracks?: { length: number }
      }
      const hasSound = () =>
        (counted.webkitAudioDecodedByteCount ?? 0) > 0 ||
        !!counted.mozHasAudio ||
        (counted.audioTracks?.length ?? 0) > 0
      // Only WebM checks sound. Chromium counts decoded audio bytes as playback advances; WebKit
      // lists the tracks at once, and on Linux its playback may never advance.
      if (type === 'video/webm' && !hasSound()) {
        await video.play()
        await new Promise((resolve) => (video.ontimeupdate = resolve))
        video.pause()
      }
      const sound = hasSound()
      URL.revokeObjectURL(video.src)
      return { duration: video.duration, width: video.videoWidth, height: video.videoHeight, sound }
    },
    { data: [...bytes], type },
  )
}
