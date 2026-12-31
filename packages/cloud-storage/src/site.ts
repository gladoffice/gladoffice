// SPDX-License-Identifier: Apache-2.0
// What the targets of a published website share (docs/spec/publish-site.md, 2): its files and the
// one error.
import type { PublishReason } from '@gladoffice/platform/publish-site'
import type { SitePlace } from '@gladoffice/platform/site-place'
import { unzipCapped } from '@gladoffice/platform/unzip-capped'

export class PublishError extends Error {
  /** set once the site may exist there: it is this document's from then on */
  placed?: SitePlace
  constructor(
    readonly reason: PublishReason,
    readonly detail?: string,
  ) {
    super(detail ? `${reason}: ${detail}` : reason)
    this.name = 'PublishError'
  }
}

/** the files of a Website folder export, a zip; the caps are above what any target takes */
export function siteFiles(zip: Uint8Array): Map<string, Uint8Array> {
  const files = unzipCapped(zip, { entry: 2 ** 31, total: 2 ** 31, count: 40_000 })
  return new Map(Object.entries(files).filter(([path]) => !path.endsWith('/')))
}
