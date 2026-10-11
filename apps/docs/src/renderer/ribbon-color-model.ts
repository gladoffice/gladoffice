// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The palette itself is @gladoffice/ui/color-palette; this maps its swatches to string keys.
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'

const DOC_THEME_COLORS: Array<{ nameKey: StringKey; hex: string }> = [
  { nameKey: 'ribbonColorWhite', hex: 'FFFFFF' },
  { nameKey: 'ribbonColorBlack', hex: '000000' },
  { nameKey: 'ribbonColorLightGray', hex: 'E7E6E6' },
  { nameKey: 'ribbonColorBlueGray', hex: '0E2841' },
  { nameKey: 'ribbonColorBlue', hex: '156082' },
  { nameKey: 'ribbonColorOrange', hex: 'E97132' },
  { nameKey: 'ribbonColorGreen', hex: '196B24' },
  { nameKey: 'ribbonColorSkyBlue', hex: '0F9ED5' },
  { nameKey: 'ribbonColorPurple', hex: 'A02B93' },
  { nameKey: 'ribbonColorLightGreenAlt', hex: '4EA72E' },
]

/** Word standard colors */
const DOC_STANDARD_COLORS: Array<{ nameKey: StringKey; hex: string }> = [
  { nameKey: 'ribbonColorDarkRed', hex: 'C00000' },
  { nameKey: 'ribbonColorRed', hex: 'FF0000' },
  { nameKey: 'ribbonColorOrange', hex: 'FFC000' },
  { nameKey: 'ribbonColorYellow', hex: 'FFFF00' },
  { nameKey: 'ribbonColorLightGreen', hex: '92D050' },
  { nameKey: 'ribbonColorGreen', hex: '00B050' },
  { nameKey: 'ribbonColorLightBlue', hex: '00B0F0' },
  { nameKey: 'ribbonColorBlue', hex: '0070C0' },
  { nameKey: 'ribbonColorDarkBlue', hex: '002060' },
  { nameKey: 'ribbonColorPurple', hex: '7030A0' },
]

/** Translated tooltip names for the shared picker's named swatches */
export const COLOR_NAME_KEYS: Record<string, StringKey> = Object.fromEntries(
  [...DOC_THEME_COLORS, ...DOC_STANDARD_COLORS].map((c) => [c.hex, c.nameKey]),
)

export interface RibbonColorPaletteProps {
  current: string | null
  noneLabel: string
  onPick: (hex: string | null) => void
  canEdit?: boolean
}
