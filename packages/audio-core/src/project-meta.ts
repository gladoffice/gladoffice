// SPDX-License-Identifier: Apache-2.0
/**
 * A project's `meta` (docs/format/gladaudio.md, The project's tags): the common metadata and
 * a sound's own `album` and `date`. Shared by the document, its op, the file and the tags.
 */
import { cleanMetadata, type Metadata } from '@gladoffice/gladformat/metadata'

export type ProjectMeta = Metadata & { album?: string; date?: string }

/** `meta` as it is kept and written: empty values left out, the fields in the format's order */
export function cleanProjectMeta(meta: ProjectMeta): ProjectMeta {
  return {
    ...cleanMetadata(meta),
    ...(meta.album ? { album: meta.album } : {}),
    ...(meta.date ? { date: meta.date } : {}),
  }
}
