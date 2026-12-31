// SPDX-License-Identifier: Apache-2.0
import { Buffer } from 'buffer'
import { XMLValidator } from 'fast-xml-parser'
import type { PackageArchive } from '../zip'
import { withRelationshipPrefix } from './quotes'

/** each part's bytes that need no check: as opened, or found well-formed by a save */
const known = new WeakMap<PackageArchive, Map<string, Uint8Array>>()

/** the parts as the file had them: a save passes them through, damaged or not */
export function trustParts(archive: PackageArchive): PackageArchive {
  known.set(archive, new Map(archive.entries))
  return archive
}

const isUntouched = (archive: PackageArchive, path: string): boolean =>
  known.get(archive)?.get(path) === archive.entries.get(path)

/** Whether no edit wrote the list of content types or took away a part it names */
export const typesUntouched = (archive: PackageArchive): boolean =>
  isUntouched(archive, '[Content_Types].xml') &&
  [...(known.get(archive)?.keys() ?? [])].every((path) => archive.entries.has(path))

function check(path: string, xml: string): void {
  // a byte-order mark before the declaration is no markup
  const result = XMLValidator.validate(xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml)
  if (result !== true)
    throw new Error(`Refusing to save damaged XML in ${path} (line ${result.err.line})`)
  // the validator lets an ampersand that starts no reference through (comments and CDATA
  // may hold one)
  const markup = xml.includes('<!')
    ? xml.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    : xml
  if (/&(?![A-Za-z_][\w.-]*;|#\d+;|#x[0-9A-Fa-f]+;)/.test(markup))
    throw new Error(`Refusing to save damaged XML in ${path} (a bare ampersand)`)
}

/**
 * Stops a save that would write a changed part that is not well-formed XML; `patched` has the
 * parts the save writes in place of the archive's. The validator knows no namespaces, so
 * a changed part first gets the relationship prefix its new entries are written with.
 */
export function checkParts(archive: PackageArchive, patched: ReadonlyMap<string, string>): void {
  for (const [path, xml] of patched) check(path, xml)
  let parts = known.get(archive)
  if (!parts) known.set(archive, (parts = new Map()))
  for (const [path, bytes] of archive.entries) {
    if (patched.has(path) || isUntouched(archive, path) || !/\.(?:xml|rels)$/i.test(path)) continue
    const text = Buffer.from(bytes).toString('utf8')
    const xml = withRelationshipPrefix(text)
    check(path, xml)
    const written = xml === text ? bytes : Buffer.from(xml, 'utf8')
    archive.entries.set(path, written)
    parts.set(path, written)
  }
}
