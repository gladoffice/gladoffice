// SPDX-License-Identifier: Apache-2.0
/**
 * The song's metadata in MusicXML's `<identification>` (docs/format/README.md, Common
 * metadata › In other formats; interchange.md, Song metadata): one `<creator type="ROLE">`
 * an author, `<rights>` the license or the licence text, `<source>` the source, and the
 * description a `<miscellaneous-field>`.
 */
import { escapeMarkup as x } from '@gladoffice/platform/escape'
import {
  cleanMetadata,
  isSpdxExpression,
  readMetadata,
  type Metadata,
} from '@gladoffice/gladformat/metadata'
import type { MusicMeta } from '../model'
import { child, children, value, type Xml } from './musicxml-xml'

/** `<identification>` for `meta`, or nothing when it has no field MusicXML holds there. */
export function identificationXml(meta: MusicMeta): string {
  const rights = meta.license ?? meta.licenseText
  const body = [
    ...(meta.authors ?? []).map(
      (a) => `<creator type="${x(a.role ?? 'author')}">${x(a.name)}</creator>`,
    ),
    ...(rights ? [`<rights>${x(rights)}</rights>`] : []),
    ...(meta.source ? [`<source>${x(meta.source)}</source>`] : []),
    ...(meta.description
      ? [
          `<miscellaneous><miscellaneous-field name="description">${x(meta.description)}</miscellaneous-field></miscellaneous>`,
        ]
      : []),
  ].join('')
  return body ? `<identification>${body}</identification>` : ''
}

/**
 * The metadata `<identification>` gives: a creator without `type` is an author, `poet` a
 * lyricist; `<rights>` is the license when it is an SPDX expression, else the licence text.
 * Malformed values are left out.
 */
export function readIdentification(root: Xml): Metadata {
  const id = child(root, 'identification')
  const authors = children(id, 'creator').flatMap((c) => {
    const name = value(c).trim()
    const type = c.attrs.type?.trim() || 'author'
    return name ? [{ name, role: type === 'poet' ? 'lyricist' : type }] : []
  })
  const rights = children(id, 'rights')
    .map((r) => value(r).trim())
    .find(Boolean)
  const source = value(id, 'source').trim()
  const field = children(child(id, 'miscellaneous'), 'miscellaneous-field').find(
    (f) => f.attrs.name === 'description',
  )
  const description = field && value(field).trim()
  // a role that is not a name of the growing list falls back to author (readMetadata)
  return cleanMetadata(
    readMetadata({
      ...(authors.length ? { authors } : {}),
      ...(rights ? (isSpdxExpression(rights) ? { license: rights } : { licenseText: rights }) : {}),
      ...(source ? { source } : {}),
      ...(description ? { description } : {}),
    }),
  )
}
