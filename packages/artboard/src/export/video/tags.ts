// SPDX-License-Identifier: Apache-2.0
/**
 * A video's Info as MP4 tags (docs/format/README.md, Common metadata, In other formats):
 * `©nam` the title, `©ART` the artists (else every author), `©wrt` the composers, `desc` the
 * description, `cprt` the license (else its text). In the shape of Mediabunny's
 * `MetadataTags`, plain data, so it crosses to the export worker.
 */
import { artistNames, authorNames, joinList } from '@gladoffice/gladformat/metadata'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'

export interface VideoTags {
  title?: string
  artist?: string
  /** the `ilst` atoms Mediabunny has no field for */
  raw?: Record<string, string>
}

/** The tags of `info`; undefined when it gives none. */
export function videoTags(info: DocInfo | undefined): VideoTags | undefined {
  if (!info) return undefined
  const tags: VideoTags = {}
  if (info.title) tags.title = info.title
  const artists = joinList(artistNames(info))
  if (artists) tags.artist = artists
  const raw: Record<string, string> = {}
  const composers = joinList(authorNames(info, 'composer'))
  if (composers) raw['©wrt'] = composers
  if (info.description) raw.desc = info.description
  const rights = info.license || info.licenseText
  if (rights) raw.cprt = rights
  if (Object.keys(raw).length) tags.raw = raw
  return Object.keys(tags).length ? tags : undefined
}
