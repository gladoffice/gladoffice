// SPDX-License-Identifier: Apache-2.0
import { desktopFontReader } from '@gladoffice/platform/desktop-fonts'
import { deviceFontFile, grantedDeviceFonts, normaliseName, pickLocalFontFace } from './device'
import { faceCount, faceIndexOf, faceStyle, nameString } from './sfnt'

/**
 * A device font's file for one face, for the code that embeds it (docs/spec/font-embedding.md,
 * section 8; fonts.md, Exports): through Local Font Access once granted, else the desktop
 * app's native reader. Loaded with that code, never in a first open (device.ts is).
 */

/** What the native reader is asked: an installed face by family and style. */
interface NativeFontQuery {
  family: string
  bold: boolean
  italic: boolean
}

type NativeFontReader = (query: NativeFontQuery) => Promise<Uint8Array | null>

/** undefined: not looked up yet; the desktop app's `font_file` command by default */
let nativeReader: NativeFontReader | null | undefined
const currentReader = (): NativeFontReader | null =>
  nativeReader === undefined ? (nativeReader = desktopFontReader()) : nativeReader
const nativeReads = new Map<string, Promise<Uint8Array | null>>()

/**
 * The platform's reader of installed font files (the desktop app's `font_file` command),
 * used where Local Font Access is missing or not granted; null removes it.
 */
export function setNativeFontReader(
  reader:
    | ((query: { family: string; bold: boolean; italic: boolean }) => Promise<Uint8Array | null>)
    | null,
): void {
  nativeReader = reader
  nativeReads.clear()
}

/** Whether a native reader is set (the desktop app). */
export function hasNativeFontReader(): boolean {
  return currentReader() !== null
}

/** The native reader's file for a face, once per query; null when it has none or fails. */
function readNative(query: NativeFontQuery): Promise<Uint8Array | null> {
  const reader = currentReader()
  if (!reader) return Promise.resolve(null)
  const key = `${normaliseName(query.family)}|${+query.bold}|${+query.italic}`
  let read = nativeReads.get(key)
  if (!read) {
    read = reader(query).then(
      (bytes) => (bytes && bytes.length > 0 ? bytes : null),
      () => null,
    )
    nativeReads.set(key, read)
  }
  return read
}

/** Whether face `index` of `bytes` is named `family` (typographic, legacy or full name). */
function namedFamily(bytes: Uint8Array, index: number, family: string): boolean {
  const wanted = normaliseName(family)
  const names = [16, 1].map((id) => normaliseName(nameString(bytes, id, index)))
  return names.includes(wanted) || normaliseName(nameString(bytes, 4, index)).startsWith(wanted)
}

/**
 * The face of `bytes` named `family` that best matches the style, or -1. A file whose
 * faces carry another family's name (a substitute the system aliases) gives -1.
 */
function matchingFace(bytes: Uint8Array, family: string, bold: boolean, italic: boolean): number {
  let best = -1
  let bestScore = -1
  for (let i = 0; i < faceCount(bytes); i++) {
    if (!namedFamily(bytes, i, family)) continue
    const style = faceStyle(bytes, i)
    const score = (style.weight >= 600 === bold ? 2 : 0) + (style.italic === italic ? 2 : 0)
    if (score > bestScore) [best, bestScore] = [i, score]
  }
  return best
}

/** An installed face's file and the face's index in it (a collection holds several). */
export interface DeviceFaceFile {
  bytes: Uint8Array
  faceIndex: number
}

/**
 * The file of the installed face of `family` closest to the style, never prompting:
 * through Local Font Access once granted, else the native reader. Null when neither can
 * read it, or when the face the system gives belongs to another family.
 */
export async function deviceFaceFile(
  family: string,
  bold: boolean,
  italic: boolean,
): Promise<DeviceFaceFile | null> {
  const fonts = await grantedDeviceFonts()
  if (fonts) {
    const requested = `${family}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}`
    const font = pickLocalFontFace(fonts, requested)
    const bytes = font && (await deviceFontFile(font))
    if (font && bytes) return { bytes, faceIndex: faceIndexOf(bytes, font.postscriptName) }
    if (!currentReader()) return null
  }
  const bytes = await readNative({ family, bold, italic })
  if (!bytes) return null
  const faceIndex = matchingFace(bytes, family, bold, italic)
  return faceIndex < 0 ? null : { bytes, faceIndex }
}
