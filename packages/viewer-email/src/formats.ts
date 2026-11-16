// SPDX-License-Identifier: Apache-2.0
/**
 * The Email viewer's Save As formats (docs/spec/viewers.md, Email), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

export const EMAIL_FORMATS = {
  pdf: { id: 'pdf', extensions: ['pdf'], mimeType: 'application/pdf' },
  eml: { id: 'eml', extensions: ['eml'], mimeType: 'message/rfc822' },
} satisfies Record<string, SaveFormat>
