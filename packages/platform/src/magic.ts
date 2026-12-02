// SPDX-License-Identifier: Apache-2.0
/**
 * The format a file's first bytes name (docs/spec/conversions.md, Unknown files). The
 * shell's router (apps/web/src/unknown-file.ts) turns `ext` into the kind that opens it;
 * the hex viewer shows `label`. No list of kinds here, and no decompression: a ZIP is
 * named by the names of its first entries.
 */
export interface MagicFormat {
  /** a stable id */
  id: string
  /** the format's own name, never translated */
  label: string
  /** the extension a file of this format usually has, without the dot */
  ext: string
}

const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0))

function at(bytes: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (bytes.length < offset + pattern.length) return false
  return pattern.every((byte, index) => bytes[offset + index] === byte)
}

const u16 = (bytes: Uint8Array, offset: number) => bytes[offset]! | (bytes[offset + 1]! << 8)
const u32 = (bytes: Uint8Array, offset: number) =>
  (u16(bytes, offset) | (u16(bytes, offset + 2) << 16)) >>> 0
const u32be = (bytes: Uint8Array, offset: number) =>
  ((bytes[offset]! << 24) |
    (bytes[offset + 1]! << 16) |
    (bytes[offset + 2]! << 8) |
    bytes[offset + 3]!) >>>
  0

const format = (id: string, label: string, ext = id): MagicFormat => ({ id, label, ext })

/** the format the bytes name, or undefined when the table has no match */
export function sniffMagic(bytes: Uint8Array): MagicFormat | undefined {
  if (at(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) || at(bytes, 0, [0x50, 0x4b, 0x05, 0x06]))
    return zipFormat(bytes)
  if (at(bytes, 0, ascii('%PDF-'))) return format('pdf', 'PDF')
  if (at(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return format('png', 'PNG')
  if (at(bytes, 0, [0xff, 0xd8, 0xff])) return format('jpeg', 'JPEG', 'jpg')
  if (at(bytes, 0, ascii('GIF87a')) || at(bytes, 0, ascii('GIF89a'))) return format('gif', 'GIF')
  if (at(bytes, 0, ascii('RIFF'))) {
    if (at(bytes, 8, ascii('WEBP'))) return format('webp', 'WebP')
    if (at(bytes, 8, ascii('WAVE'))) return format('wav', 'WAV')
  }
  if (
    at(bytes, 0, ascii('BM')) &&
    bytes.length > 18 &&
    [12, 40, 52, 56, 108, 124].includes(u32(bytes, 14))
  )
    return format('bmp', 'BMP')
  if (at(bytes, 0, [0, 0, 1, 0]) && bytes.length > 22 && u16(bytes, 4) > 0 && bytes[9] === 0)
    return format('ico', 'ICO')
  if (at(bytes, 0, [0x49, 0x49, 0x2a, 0]) || at(bytes, 0, [0x4d, 0x4d, 0, 0x2a]))
    return format('tiff', 'TIFF', 'tif')
  if (at(bytes, 0, ascii('8BPS'))) return format('psd', 'PSD')
  if (at(bytes, 4, ascii('ftyp'))) return isoFormat(bytes)
  if (
    ['moov', 'mdat', 'wide', 'free'].some((box) => at(bytes, 4, ascii(box))) &&
    u32be(bytes, 0) >= 8
  )
    return format('mov', 'QuickTime', 'mov')
  if (at(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) {
    const head = String.fromCharCode(...bytes.subarray(0, 64))
    return head.includes('webm') ? format('webm', 'WebM') : format('mkv', 'Matroska')
  }
  if (at(bytes, 0, ascii('ID3')) || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe2))
    return format('mp3', 'MP3')
  if (at(bytes, 0, ascii('fLaC'))) return format('flac', 'FLAC')
  if (at(bytes, 0, ascii('OggS'))) return format('ogg', 'Ogg')
  if (at(bytes, 0, ascii('MThd'))) return format('midi', 'MIDI', 'mid')
  if (at(bytes, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])) return format('7z', '7z')
  if (at(bytes, 0, ascii('Rar!\x1a\x07'))) return format('rar', 'RAR')
  if (at(bytes, 0, [0x1f, 0x8b])) return format('gzip', 'gzip', 'gz')
  if (at(bytes, 257, ascii('ustar'))) return format('tar', 'TAR')
  if (at(bytes, 0, ascii('OTTO'))) return format('otf', 'OpenType')
  if ((at(bytes, 0, [0, 1, 0, 0]) || at(bytes, 0, ascii('true'))) && bytes.length > 12) {
    const tables = (bytes[4]! << 8) | bytes[5]!
    if (tables > 0 && tables < 100) return format('ttf', 'TrueType')
  }
  if (at(bytes, 0, ascii('wOFF'))) return format('woff', 'WOFF')
  if (at(bytes, 0, ascii('wOF2'))) return format('woff2', 'WOFF2')
  if (at(bytes, 0, ascii('SQLite format 3\0'))) return format('sqlite', 'SQLite')
  if (at(bytes, 0, [0x7f, 0x45, 0x4c, 0x46])) return format('elf', 'ELF', 'so')
  if (at(bytes, 0, ascii('MZ')) && bytes.length > 0x40) {
    const pe = u32(bytes, 0x3c)
    if (at(bytes, pe, [0x50, 0x45, 0, 0])) return format('pe', 'PE', 'exe')
  }
  const machO = [
    [0xfe, 0xed, 0xfa, 0xce],
    [0xfe, 0xed, 0xfa, 0xcf],
    [0xce, 0xfa, 0xed, 0xfe],
    [0xcf, 0xfa, 0xed, 0xfe],
  ]
  if (machO.some((magic) => at(bytes, 0, magic))) return format('macho', 'Mach-O', 'dylib')
  // a universal binary; a Java class file shares the magic but carries a version of 45 or more
  if (at(bytes, 0, [0xca, 0xfe, 0xba, 0xbe]) && bytes.length >= 8 && u32be(bytes, 4) < 40)
    return format('macho', 'Mach-O', 'dylib')
  if (at(bytes, 0, [0, 0x61, 0x73, 0x6d])) return format('wasm', 'WebAssembly', 'wasm')
  if (at(bytes, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return cfbFormat(bytes)
  if (at(bytes, 0, ascii('{\\rtf'))) return format('rtf', 'RTF')
  if (isGlb(bytes)) return format('glb', 'glTF binary')
  return undefined
}

/**
 * A GLB header, not just its magic: `glTF`, version 2, a total length that holds the
 * header and a chunk, and a first chunk of type `JSON` (glTF 2.0, GLB file format).
 */
function isGlb(bytes: Uint8Array): boolean {
  return (
    at(bytes, 0, ascii('glTF')) &&
    bytes.length >= 20 &&
    u32(bytes, 4) === 2 &&
    u32(bytes, 8) >= 28 &&
    at(bytes, 16, ascii('JSON'))
  )
}

/**
 * ISO base media files (MP4, MOV, M4A, HEIC, AVIF): AVIF or HEIC when any brand in the
 * `ftyp` box says so (a HEIF image's major brand may be the generic `mif1`), AVIF first,
 * else by the major brand
 */
function isoFormat(bytes: Uint8Array): MagicFormat {
  const text = (from: number) => String.fromCharCode(...bytes.subarray(from, from + 4))
  const brand = text(8)
  const brands = [brand]
  const size = Math.min(bytes.length, u32be(bytes, 0))
  for (let offset = 16; offset + 4 <= size; offset += 4) brands.push(text(offset))
  if (brands.some((b) => /^(?:avif|avis)$/.test(b))) return format('avif', 'AVIF')
  if (brands.some((b) => /^(?:heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(b)))
    return format('heic', 'HEIC')
  if (brand === 'qt  ') return format('mov', 'QuickTime', 'mov')
  if (/^M4[AB] $/.test(brand)) return format('m4a', 'M4A')
  return format('mp4', 'MP4')
}

/** the names of a ZIP's entries, from its central directory, else its local headers */
export function zipNames(bytes: Uint8Array): string[] {
  const decoder = new TextDecoder()
  const names: string[] = []
  // the end of central directory record, in the last 64 KiB and 22 bytes
  for (let end = bytes.length - 22; end >= Math.max(0, bytes.length - 65_557); end--) {
    if (!at(bytes, end, [0x50, 0x4b, 0x05, 0x06])) continue
    let offset = u32(bytes, end + 16)
    for (let index = u16(bytes, end + 10); index > 0; index--) {
      if (!at(bytes, offset, [0x50, 0x4b, 0x01, 0x02])) break
      const length = u16(bytes, offset + 28)
      names.push(decoder.decode(bytes.subarray(offset + 46, offset + 46 + length)))
      offset += 46 + length + u16(bytes, offset + 30) + u16(bytes, offset + 32)
    }
    if (names.length) return names
    break
  }
  // a truncated or odd file: walk the local headers while their sizes are known
  let offset = 0
  while (names.length < 200 && at(bytes, offset, [0x50, 0x4b, 0x03, 0x04])) {
    const length = u16(bytes, offset + 26)
    names.push(decoder.decode(bytes.subarray(offset + 30, offset + 30 + length)))
    if (u16(bytes, offset + 6) & 8) break
    offset += 30 + length + u16(bytes, offset + 28) + u32(bytes, offset + 18)
  }
  return names
}

/** an EPUB or OpenDocument file's stored `mimetype`, which the formats put first */
function zipMimetype(bytes: Uint8Array): string | undefined {
  if (u16(bytes, 26) !== 8 || !at(bytes, 30, ascii('mimetype')) || u16(bytes, 8) !== 0) return
  const start = 38 + u16(bytes, 28)
  return new TextDecoder().decode(bytes.subarray(start, start + u32(bytes, 18))).trim()
}

function zipFormat(bytes: Uint8Array): MagicFormat {
  const mimetype = zipMimetype(bytes)
  if (mimetype === 'application/epub+zip') return format('epub', 'EPUB')
  // a .glad package (docs/spec/editors/design.md, The .glad file; zip-head.ts reads its kind)
  if (mimetype === 'application/vnd.gladoffice.design+zip')
    return format('glad', 'GladOffice design')
  // a .gladdoc package (docs/spec/gladdoc.md), which Docs opens by its bytes
  if (mimetype === 'application/vnd.gladoffice.document+zip')
    return format('gladdoc', 'GladOffice document')
  // a .gladsheet package (docs/spec/gladsheet.md), which Sheets opens by its bytes
  if (mimetype === 'application/vnd.gladoffice.spreadsheet+zip')
    return format('gladsheet', 'GladOffice spreadsheet')
  const od = /^application\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation)$/.exec(
    mimetype ?? '',
  )
  if (od?.[1] === 'text') return format('odt', 'OpenDocument Text')
  if (od?.[1] === 'spreadsheet') return format('ods', 'OpenDocument Spreadsheet')
  if (od?.[1] === 'presentation') return format('odp', 'OpenDocument Presentation')
  const names = zipNames(bytes)
  const has = (test: (name: string) => boolean) => names.some(test)
  if (has((name) => name === '[Content_Types].xml')) {
    if (has((name) => name.startsWith('word/'))) return format('docx', 'DOCX')
    if (has((name) => name.startsWith('xl/'))) return format('xlsx', 'XLSX')
    if (has((name) => name.startsWith('ppt/'))) return format('pptx', 'PPTX')
  }
  if (has((name) => name === 'META-INF/container.xml') && has((name) => name.endsWith('.opf')))
    return format('epub', 'EPUB')
  if (has((name) => name === 'AndroidManifest.xml')) return format('apk', 'APK', 'zip')
  if (has((name) => name === 'META-INF/MANIFEST.MF')) return format('jar', 'JAR', 'zip')
  return format('zip', 'ZIP')
}

/** an old Office file (Compound File Binary) by the streams its directory names */
function cfbFormat(bytes: Uint8Array): MagicFormat {
  const utf16 = (text: string) => Array.from(text, (char) => [char.charCodeAt(0), 0]).flat()
  const contains = (text: string) => {
    const pattern = utf16(text)
    const first = pattern[0]!
    for (let index = bytes.indexOf(first); index >= 0; index = bytes.indexOf(first, index + 1))
      if (at(bytes, index, pattern)) return true
    return false
  }
  if (contains('WordDocument')) return format('doc', 'Word 97-2003', 'doc')
  if (contains('Workbook') || contains('Book')) return format('xls', 'Excel 97-2003', 'xls')
  if (contains('PowerPoint Document')) return format('ppt', 'PowerPoint 97-2003', 'ppt')
  if (contains('__substg1.0_')) return format('msg', 'Outlook message', 'msg')
  return format('cfb', 'Compound File Binary', 'cfb')
}
