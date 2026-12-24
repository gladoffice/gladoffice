// SPDX-License-Identifier: Apache-2.0
// Old Office files (Compound File Binary) by their bytes, apart from the magic-byte table
// (`./magic`), so an editor's first open can ask about macros without loading that table.
import { at, u32, zipNames } from './zip-names'

/** a compound file's first 8 bytes */
export const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/** whether a compound file names a stream `text` (names are UTF-16LE) */
export function hasStream(bytes: Uint8Array, text: string): boolean {
  const pattern = Array.from(text, (char) => [char.charCodeAt(0), 0]).flat()
  const first = pattern[0]!
  for (let index = bytes.indexOf(first); index >= 0; index = bytes.indexOf(first, index + 1))
    if (at(bytes, index, pattern)) return true
  return false
}

/** An OLE compound file by its first 8 bytes: what an encrypted package is, never a ZIP. */
export const isCompoundFile = (bytes: Uint8Array): boolean => at(bytes, 0, CFB)

/**
 * A ppt's VBAInfoContainer and the header of its VBAInfoAtom (MS-PPT 2.4.10, 2.10.27); the
 * container's recVer/recInstance byte varies, so the match starts at its recType.
 */
const VBA_INFO = [0xff, 0x03, 0x14, 0, 0, 0, 0x02, 0, 0, 0x04, 0x0c, 0, 0, 0]

/** a Basic module or a script of an OpenDocument file; LibreOffice also writes empty libraries */
const ODF_MACRO =
  /^(?:Basic|Scripts)\/(?:.+\/)?(?!script-l[bc]\.xml$|parcel-descriptor\.xml$)[^/]+$/

/**
 * Whether an old Office or OpenDocument file holds macros (docs/spec/conversions.md, 11, A
 * legacy file with macros): a `_VBA_PROJECT` stream in an xls or doc; a ppt compresses its project into
 * the PowerPoint Document stream, where the VBAInfoAtom's fHasMacros says it is there.
 */
export function hasLegacyMacros(bytes: Uint8Array): boolean {
  if (at(bytes, 0, [0x50, 0x4b])) {
    const names = zipNames(bytes)
    return names.includes('META-INF/manifest.xml') && names.some((name) => ODF_MACRO.test(name))
  }
  if (!isCompoundFile(bytes)) return false
  if (hasStream(bytes, '_VBA_PROJECT')) return true
  for (let index = bytes.indexOf(0xff); index >= 0; index = bytes.indexOf(0xff, index + 1))
    if (at(bytes, index, VBA_INFO) && u32(bytes, index + 18) === 1) return true
  return false
}

/** Every type drops the macros, the file's own too: each shows the macros caution. */
export const withMacrosCaution = <T extends object>(formats: T[]): (T & { macros: true })[] =>
  formats.map((format) => ({ ...format, macros: true as const }))
