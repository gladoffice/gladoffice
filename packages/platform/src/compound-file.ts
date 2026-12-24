// SPDX-License-Identifier: Apache-2.0
// Old Office files (Compound File Binary) by their bytes, apart from the magic-byte table
// (`./magic`), so an editor's first open can ask about macros without loading that table.
import { hasStream, isCompoundFile, isEncryptedPackage } from './protected-package'
import { at, u16, u32, zipNames } from './zip-names'

export * from './protected-package'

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

/** The CurrentUserAtom's size and the headerToken of an encrypted deck (MS-PPT 2.3.2) */
const PPT_ENCRYPTED = [0x14, 0, 0, 0, 0xdf, 0xc4, 0xd1, 0xf3]

/**
 * Whether an Office file has a password to open: an encrypted package, an xls with a FilePass
 * record after its BOF (MS-XLS 2.4.117), a doc whose Fib says fEncrypted (MS-DOC 2.5.2) or an
 * encrypted ppt. Streams start at multiples of 64 bytes. Ask it only of a file that failed to
 * open: Excel also writes FilePass with a built-in password, which opens without asking.
 */
export function needsPassword(bytes: Uint8Array): boolean {
  if (!isCompoundFile(bytes)) return false
  if (isEncryptedPackage(bytes)) return true
  for (let i = 512; i < bytes.length; i += 64) {
    // the BOF of BIFF5 or BIFF8 workbook globals, then an optional WriteProtect
    if (at(bytes, i, [0x09, 0x08]) && at(bytes, i + 6, [0x05, 0])) {
      const next = i + 4 + bytes[i + 2]!
      if (at(bytes, at(bytes, next, [0x86, 0, 0, 0]) ? next + 4 : next, [0x2f, 0])) return true
    } else if (at(bytes, i, [0xec, 0xa5])) {
      const nFibBack = u16(bytes, i + 12)
      if ((nFibBack === 0xbf || nFibBack === 0xc1) && bytes[i + 11]! & 1) return true
    } else if (at(bytes, i, [0, 0, 0xf6, 0x0f]) && at(bytes, i + 8, PPT_ENCRYPTED)) return true
  }
  return false
}

/** Every type drops the macros, the file's own too: each shows the macros caution. */
export const withMacrosCaution = <T extends object>(formats: T[]): (T & { macros: true })[] =>
  formats.map((format) => ({ ...format, macros: true as const }))
