// SPDX-License-Identifier: Apache-2.0
/**
 * The first entries of a ZIP, read without decompression: the stored `mimetype` EPUB,
 * OpenDocument and `.glad` put first, and the `kind` a `.glad` stores next. Small, so the
 * shell reads a design's kind on its first load; the magic table (magic.ts) stays out.
 */
export const ascii = (text: string) => Array.from(text, (char) => char.charCodeAt(0))

export function at(bytes: Uint8Array, offset: number, pattern: readonly number[]): boolean {
  if (bytes.length < offset + pattern.length) return false
  return pattern.every((byte, index) => bytes[offset + index] === byte)
}

export const u16 = (bytes: Uint8Array, offset: number) => bytes[offset]! | (bytes[offset + 1]! << 8)
export const u32 = (bytes: Uint8Array, offset: number) =>
  (u16(bytes, offset) | (u16(bytes, offset + 2) << 16)) >>> 0

/** an EPUB or OpenDocument file's stored `mimetype`, which the formats put first */
export function zipMimetype(bytes: Uint8Array): string | undefined {
  if (u16(bytes, 26) !== 8 || !at(bytes, 30, ascii('mimetype')) || u16(bytes, 8) !== 0) return
  const start = 38 + u16(bytes, 28)
  return new TextDecoder().decode(bytes.subarray(start, start + u32(bytes, 18))).trim()
}

/** the `mimetype` of a `.glad` package (docs/spec/editors/design.md, The .glad file) */
export const GLAD_MIMETYPE = 'application/vnd.gladoffice.design+zip'

/** A `.glad` package: a ZIP whose first entry is the stored `mimetype` of a design. */
export const isGladPackage = (bytes: Uint8Array): boolean =>
  at(bytes, 0, [0x50, 0x4b, 0x03, 0x04]) &&
  u16(bytes, 28) === 0 &&
  zipMimetype(bytes) === GLAD_MIMETYPE

/**
 * The kind a `.glad` package names in its stored `kind` entry, right after `mimetype`, read
 * without decompression (the shell's routing and Recent tiles); undefined without one.
 */
export function gladPackageKind(bytes: Uint8Array): string | undefined {
  if (!isGladPackage(bytes)) return undefined
  const offset = 38 + u32(bytes, 18)
  if (!at(bytes, offset, [0x50, 0x4b, 0x03, 0x04]) || u16(bytes, offset + 8) !== 0) return
  if (u16(bytes, offset + 26) !== 4 || !at(bytes, offset + 30, ascii('kind'))) return
  const start = offset + 34 + u16(bytes, offset + 28)
  const kind = new TextDecoder().decode(bytes.subarray(start, start + u32(bytes, offset + 18)))
  return /^[a-z]{1,16}$/.test(kind) ? kind : undefined
}

