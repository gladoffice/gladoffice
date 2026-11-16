// SPDX-License-Identifier: Apache-2.0
/**
 * The Calendar and contacts viewer's Save As formats (docs/spec/viewers.md, Calendar and contacts), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const CALENDAR_FORMATS = {
  csv: { id: 'csv', extensions: ['csv'], mimeType: 'text/csv' },
  xlsx: {
    id: 'xlsx',
    extensions: ['xlsx'],
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
} satisfies Record<string, SaveFormat>
