// SPDX-License-Identifier: Apache-2.0
/**
 * The Notebook viewer's Save As formats (docs/spec/viewers.md, Notebook), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const NOTEBOOK_FORMATS = {
  html: { id: 'html', extensions: ['html'], mimeType: 'text/html' },
  pdf: { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  py: { id: 'py', extensions: ['py'], mimeType: 'text/x-python' },
} satisfies Record<string, SaveFormat>
