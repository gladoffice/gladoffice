// SPDX-License-Identifier: Apache-2.0
// What the presentation needs of a part that is new in it.
import type { PackageArchive } from '../zip'

/** The number for a new master or layout: they share one space, from 2147483648 up. */
export function nextMasterNumber(archive: PackageArchive): number {
  let next = 2147483648
  for (const path of archive.entries.keys())
    if (/^ppt\/(slideMasters\/slideMaster\d+|presentation)\.xml$/.test(path))
      for (const m of archive
        .readText(path)!
        .matchAll(/<p:sld(?:Layout|Master)Id\b[^>]*\bid="(\d+)"/g))
        next = Math.max(next, Number(m[1]) + 1)
  return next
}

/** A master's layouts numbered from `first`; PowerPoint repairs a file with a number twice. */
export const numberLayouts = (masterXml: string, first: number): string =>
  masterXml.replace(/(<p:sldLayoutId\b[^>]*\bid=")\d+/g, (_all, head: string) => head + first++)

/** The presentation part with slide `id` in the section of the slide before it (its `p:sldId`). */
export function inSection(presentationXml: string, before: string | undefined, id: number): string {
  const beforeId = /\sid="(\d+)"/.exec(before ?? '')?.[1]
  return beforeId
    ? presentationXml.replace(
        new RegExp(`<p14:sldId\\s[^>]*id="${beforeId}"[^>]*/>`),
        (tag) => `${tag}<p14:sldId id="${id}"/>`,
      )
    : presentationXml
}

/**
 * A changed slide, layout or master whose root declares the prefix `r` when the part uses it:
 * other programs leave it out where they need none, and the pictures, sounds and bullets an edit
 * adds are written with it.
 */
export function withRelationshipPrefix(xml: string): string {
  const root = /<p:\w+(?=[\s>])(?:"[^"]*"|'[^']*'|[^"'>])*>/.exec(xml)
  if (!root || /\sxmlns:r\s*=/.test(root[0]) || !/\sr:\w+\s*=/.test(xml)) return xml
  const at = root.index + root[0].match(/^<p:\w+/)![0].length
  const declared = ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
  return xml.slice(0, at) + declared + xml.slice(at)
}
