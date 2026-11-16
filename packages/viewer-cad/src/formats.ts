// SPDX-License-Identifier: Apache-2.0
/**
 * The CAD drawing viewer's Save As formats (docs/spec/viewers.md, CAD drawing), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const CAD_FORMATS = {
  svg: { id: 'svg', extensions: ['svg'], mimeType: 'image/svg+xml' },
  png: { id: 'png', extensions: ['png'], mimeType: 'image/png' },
  pdf: { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
} satisfies Record<string, SaveFormat>
