// SPDX-License-Identifier: Apache-2.0
import { deviceFontFile, grantedDeviceFonts, pickLocalFontFace } from './device'
import { faceIndexOf } from './sfnt'

/**
 * A device font's file for one face, for the code that embeds it (docs/spec/font-embedding.md,
 * section 8; fonts.md, Exports): through Local Font Access once granted. Loaded with that
 * code, never in a first open (device.ts is).
 */

/** An installed face's file and the face's index in it (a collection holds several). */
export interface DeviceFaceFile {
  bytes: Uint8Array
  faceIndex: number
}

/**
 * The file of the installed face of `family` closest to the style, never prompting. Null
 * without granted access, or when it cannot be read.
 */
export async function deviceFaceFile(
  family: string,
  bold: boolean,
  italic: boolean,
): Promise<DeviceFaceFile | null> {
  const fonts = await grantedDeviceFonts()
  if (!fonts) return null
  const requested = `${family}${bold ? ' Bold' : ''}${italic ? ' Italic' : ''}`
  const font = pickLocalFontFace(fonts, requested)
  const bytes = font && (await deviceFontFile(font))
  return font && bytes ? { bytes, faceIndex: faceIndexOf(bytes, font.postscriptName) } : null
}
