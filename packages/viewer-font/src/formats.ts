// SPDX-License-Identifier: Apache-2.0
/**
 * The Font viewer's Save As formats (docs/spec/viewers.md, Font), as data: its
 * converters add the writers, the conversion table lists them (conversions.md, 10.1).
 */
import type { SaveFormat } from '@gladoffice/platform'

/** a font saves back as TrueType, or as OpenType when its outlines are CFF, and as WOFF2 */
export const FONT_FORMATS = {
  ttf: { id: 'ttf', extensions: ['ttf'], mimeType: 'font/ttf' },
  otf: { id: 'otf', extensions: ['otf'], mimeType: 'font/otf' },
  woff2: { id: 'woff2', extensions: ['woff2'], mimeType: 'font/woff2' },
} satisfies Record<string, SaveFormat>
