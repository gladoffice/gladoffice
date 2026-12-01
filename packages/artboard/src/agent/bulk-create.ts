// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import { bulkPages, canBulk, pageFields } from '../utils/bulk'
import type { DesignOpGroup } from './design-ops'
import { pageIndex } from './op-common'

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
  .describe(
    'Replace the template page with one filled copy per row. Returns the new page ids in row order.',
  )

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
    const fields = new Set(pageFields(template).map((field) => field.toLowerCase()))
    const unmatched = rows.findIndex(
      (values) => !Object.keys(values).some((key) => fields.has(key.toLowerCase())),
    )
    if (unmatched >= 0)
      throw new OpError(`Row ${unmatched + 1} must match a {{field}} on the template page.`)
    const pages = bulkPages(template, rows)
    doc.pages.splice(index, 1, ...pages)
    return { op: 'bulkCreate', ids: pages.map((copy) => copy.id) }
  },
}
