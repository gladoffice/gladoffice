// SPDX-License-Identifier: Apache-2.0
/**
 * The DjVu & XPS viewer's Save As formats (docs/spec/viewers.md, Fixed-page documents), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const PAGED_FORMATS = {
  pdf: { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  png: { id: 'png', extensions: ['png'], mimeType: 'image/png' },
} satisfies Record<string, SaveFormat>
