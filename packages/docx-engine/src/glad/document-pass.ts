// SPDX-License-Identifier: Apache-2.0
// The host's pass over the main part (docs-core's bound content controls).
import type JSZip from 'jszip'

/** `base` and `write` are given on save only. `base` is the main part as the parse read it,
 * after the open pass; a part `write` takes replaces the package's own, and it refuses (false)
 * a part the save writes from its other options. */
export type DocumentPass = (
  xml: string,
  pkg: {
    read(path: string): Promise<string | undefined>
    names: string[]
    base?: string
    write?(path: string, xml: string): boolean
  },
) => Promise<string>

/** the written package without what tells of the content it had before the edit (its thumbnail,
 * the counts and headings of docProps/app.xml) */
export async function withoutOldContent(out: JSZip): Promise<void> {
  const { dropOldContent } = await import('@gladoffice/ooxml-repair/old-content')
  await dropOldContent(
    {
      read: async (name) => out.file(name)?.async('string'),
      write: (name, xml) => void out.file(name, xml),
      remove: async (name) => void out.remove(name),
    },
    'docx',
  )
}

export async function passOnOpen(
  pass: DocumentPass | undefined,
  xml: string,
  zip: JSZip,
): Promise<string> {
  if (!pass) return xml
  return pass(xml, {
    read: async (path) => zip.file(path)?.async('string'),
    names: Object.keys(zip.files),
  })
}

/** `isTaken`: the parts the save writes from its other options */
export async function passOnSave(
  pass: DocumentPass | undefined,
  xml: string,
  base: string,
  zip: JSZip,
  isTaken: (path: string) => boolean,
): Promise<string> {
  if (!pass) return xml
  return pass(xml, {
    read: async (path) => zip.file(path)?.async('string'),
    names: Object.keys(zip.files),
    base,
    // the save copies the package's parts, so a part put back into it is written
    write: (path, part) =>
      !isTaken(path) && !!zip.file(path, part, { date: zip.file(path)?.date ?? new Date() }),
  })
}
