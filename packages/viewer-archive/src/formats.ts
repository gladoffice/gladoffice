// SPDX-License-Identifier: Apache-2.0
/**
 * The Archive viewer's Save As formats (docs/spec/viewers.md, Archive), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const ARCHIVE_FORMATS = {
  zip: { id: 'zip', extensions: ['zip'], mimeType: 'application/zip' },
} satisfies Record<string, SaveFormat>
