// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { bulkPages, canBulk, pageFieldCounts } from '../utils/bulk'
import { ID_LENGTH } from '../utils/id'
import { replacePage } from '../utils/pages'
import { sceneLength, videoLength, VIDEO_MAX } from '../video/model'
import type { DesignOpGroup } from './design-ops'
import { pageIndex } from './op-common'

const MAX_BULK_BYTES = 16 * 1024 * 1024
const utf8 = new TextEncoder()

const row = z
  .record(z.string().max(128).trim().min(1), z.string().max(2048))
  .refine((fields) => Object.keys(fields).length <= 32, 'Give at most 32 fields per row.')
const bulkCreate = z
  .strictObject({
    op: z.literal('bulkCreate'),
    page: z
      .union([z.int().nonnegative(), z.string().min(1).max(256)])
      .describe('0-based page index or page id'),
    rows: z
      .array(row)
      .min(1)
      .max(100)
      .describe(
        'One record per page. Up to 32 fields per row, with {{field}} names up to 128 characters and values up to 2048 characters',
      ),
  })
  .describe('Send alone. Replace a template (16 MiB total). Returns filled page ids in row order.')

export const bulkCreateGroup: DesignOpGroup = {
  name: 'bulk',
  summary: 'one page per row',
  schemas: { bulkCreate },
  accepts: (doc) => canBulk(doc.kind ?? 'design'),
  refusal: 'Bulk create is unavailable on websites and apps.',
  apply(doc, raw) {
    const { page, rows } = raw as z.infer<typeof bulkCreate>
    const index = pageIndex(doc, page)
    const template = doc.pages[index]!
    if (doc.kind === 'video' && !template.hidden) {
      const others = videoLength({ pages: doc.pages.filter((p) => p.id !== template.id) })
      if (others + sceneLength(template) * rows.length > VIDEO_MAX)
        throw new OpError('Use fewer rows or shorter scenes to fit the video within 30 minutes.')
    }

    // Budget one serialized template per row, reserving room for fresh ids and their references.
    const serialized = JSON.stringify(template, (_, v) =>
      typeof v === 'string' ? v.padEnd(ID_LENGTH) : v,
    )
    let bytes = utf8.encode(serialized).length * rows.length
    const counts = pageFieldCounts(template, true)
    for (const [index, row] of rows.entries()) {
      let matched = false
      for (const [key, value] of Object.entries(row)) {
        const count = counts.get(key.toLowerCase())
        if (!count) continue
        matched = true
        bytes += count * utf8.encode(JSON.stringify(value)).length
      }
      if (!matched)
        throw new OpError(`Row ${index + 1} must match a {{field}} on the template page.`)
      if (bytes > MAX_BULK_BYTES)
        throw new OpError(
          'Use fewer rows, smaller media or shorter field values to fit within 16 MiB.',
        )
    }
    const ids = replacePage(doc, index, bulkPages(template, rows))
    return { op: 'bulkCreate', ids }
  },
}
