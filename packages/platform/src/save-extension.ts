// SPDX-License-Identifier: Apache-2.0
import { PlatformError } from './errors'
import { isTextFile } from './text'
import type { BrowserFileHandle, OfficeFile } from './types'

/** Formats written as text that only their own editor reads: never plain text to rename. */
const textFormats = new Set(['rtf', 'gladmusic', 'gladsound', 'musicxml', 'abc'])
/** Other spellings of a format's extension, accepted where the format's own is required. */
const spellings: Record<string, string[]> = {
  jpg: ['jpeg'],
  jpeg: ['jpg'],
  html: ['htm'],
  htm: ['html'],
  md: ['markdown'],
  markdown: ['md'],
}

function extensionOf(name: string): string {
  return name.includes('.') ? name.split('.').pop()!.toLowerCase() : ''
}

/**
 * A file's own extension and its other spellings; none for a name without one, or whose last
 * part is no extension a save picker takes (`Contract v2.1 signed`, `x.code-workspace`).
 */
export function ownExtensions(name: string): string[] | undefined {
  const own = extensionOf(name)
  return /^[a-z0-9]{1,16}$/.test(own) ? [own, ...(spellings[own] ?? [])] : undefined
}

/**
 * The extensions a saved file's picked name must end in: the chosen format's, else the
 * file's own. Plain text may take any name; RTF stays a document and a design (JSON
 * text) a design.
 */
export function requiredExtensions(file: OfficeFile, extensions?: string[]): string[] | undefined {
  if (extensions) return extensions
  const own = extensionOf(file.name)
  if (own && !textFormats.has(own) && isTextFile(file.bytes)) return undefined
  return ownExtensions(file.name)
}

/**
 * Renaming encoded bytes is not a conversion: refused before any writer is opened. Chromium's
 * save picker has by then made the `picked` file, or emptied the one that had the name: the
 * empty file goes.
 */
export async function checkExtension(
  handle: BrowserFileHandle,
  required: string[] | undefined,
  operation: string,
  picked: boolean,
): Promise<void> {
  const own = extensionOf(handle.name)
  if (!required || required.some((extension) => extension.toLowerCase() === own)) return
  if (picked && handle.remove)
    try {
      if (!(await handle.getFile()).size) await handle.remove()
    } catch {
      // the refusal below is what the user must read
    }
  const extension = required[0]!
  throw new PlatformError(
    `Choose a filename ending in .${extension}. Changing the extension does not convert this file.`,
    'wrong-extension',
    operation,
    { params: { extension } },
  )
}
