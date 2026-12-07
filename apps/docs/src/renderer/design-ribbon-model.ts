// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { SectionSettings, ThemeColors, ThemeFonts } from '@gladoffice/docx-engine'
import type { StringKey } from '@gladoffice/docs-core/i18n/locale'
import type { PageRibbonProps } from './page-ribbon-props'

export {
  THEME_COLOR_PRESETS,
  THEME_FONT_PRESETS,
  THEME_PRESETS,
} from '@gladoffice/docs-core/editor/theme-presets'

export const WATERMARK_KEYS: StringKey[] = [
  'ribbonWatermarkConfidential',
  'ribbonWatermarkNoCopy',
  'ribbonWatermarkDraft',
  'ribbonWatermarkSample',
]

export interface DesignTabProps extends PageRibbonProps {
  pageColor: string | null
  onPageColor: (hex: string | null) => void
  section: SectionSettings | null
  onSection: (next: SectionSettings) => void
  watermark: string | null
  onWatermark: (text: string | null) => void
  themeFonts: ThemeFonts | null
  onThemeFonts: (fonts: ThemeFonts) => void
  onThemeColors: (colors: ThemeColors) => void
  /** a whole theme: its fonts and colors as one change */
  onTheme: (fonts: ThemeFonts, colors: ThemeColors) => void
  /** Themes › Import DESIGN.md…: the file's text as the theme, one change */
  onImportDesignMd?: (markdown: string) => void
}
