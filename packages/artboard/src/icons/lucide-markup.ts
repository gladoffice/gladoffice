// SPDX-License-Identifier: Apache-2.0
// Kept apart from icons/library.ts so a core module (a map's vehicles) can draw one Lucide
// icon without the library's lazy chunks.
import type { IconNode } from 'lucide'
import { escapeMarkup } from '@gladoffice/platform/escape'

/** SVG markup of a Lucide icon's inner elements */
export const lucideMarkup = (node: IconNode) =>
  node
    .map(
      ([tag, attrs]) =>
        `<${tag} ${Object.entries(attrs)
          .map(([k, v]) => `${k}="${escapeMarkup(v ?? '')}"`)
          .join(' ')}/>`,
    )
    .join('')
