// SPDX-License-Identifier: Apache-2.0
import type { ThemeColors, ThemeFonts } from '@gladoffice/docx-engine'
import type { AgentToolDef } from '../shared/ipc'

/** Design tab state: page color and the theme (fonts and colors), with the tab's presets by English name. */
export interface AiDesignAccess {
  pageColor(): string | null
  themes(): ReadonlyArray<{ name: string; fonts: ThemeFonts; colors: ThemeColors }>
  fontPresets(): ReadonlyArray<{ name: string; fonts: ThemeFonts }>
  colorPresets(): ReadonlyArray<{ name: string; colors: ThemeColors }>
  /** the Design tab's setters; only given fields change */
  set(patch: { pageColor?: string | null; fonts?: ThemeFonts; colors?: ThemeColors }): void
}

export const SET_DESIGN_TOOL: AgentToolDef = {
  name: 'set_design',
  description:
    'Design tab settings for the whole document: page color (Page Color) and the theme (Themes, Theme Fonts, Theme Colors), which restyles headings, body text and accent colors that follow the theme. Theme values are preset names as in the Design tab, e.g. theme "Office", "Facet", "Ion" or "Retrospect"; an unknown name lists the available ones. Only the fields given change.',
  inputSchema: {
    type: 'object',
    properties: {
      pageColor: {
        type: ['string', 'null'],
        description: 'page background "#RRGGBB"; null = no color',
      },
      theme: { type: 'string', description: 'theme preset: sets theme fonts and colors together' },
      themeFonts: { type: 'string', description: 'theme font preset name' },
      themeColors: { type: 'string', description: 'theme color preset name' },
    },
  },
}

const HEX = /^#?([0-9a-f]{6})$/i

function pick<T extends { name: string }>(
  list: ReadonlyArray<T>,
  value: unknown,
  field: string,
): T | string {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : ''
  const hit = list.find((entry) => entry.name.toLowerCase() === name)
  return (
    hit ?? `unknown ${field} "${String(value)}"; available: ${list.map((e) => e.name).join(', ')}`
  )
}

export function setDesign(
  input: Record<string, unknown>,
  access: AiDesignAccess,
): { output: string } | { error: string } {
  const patch: { pageColor?: string | null; fonts?: ThemeFonts; colors?: ThemeColors } = {}
  const done: string[] = []
  if (input.pageColor !== undefined) {
    if (input.pageColor === null) patch.pageColor = null
    else {
      const m = typeof input.pageColor === 'string' ? HEX.exec(input.pageColor.trim()) : null
      if (!m) return { error: 'pageColor must be "#RRGGBB" or null' }
      patch.pageColor = m[1]!.toUpperCase()
    }
    done.push(patch.pageColor ? `page color #${patch.pageColor}` : 'no page color')
  }
  if (
    input.theme !== undefined &&
    (input.themeFonts !== undefined || input.themeColors !== undefined)
  )
    return { error: 'give theme, or themeFonts / themeColors, not both' }
  if (input.theme !== undefined) {
    const theme = pick(access.themes(), input.theme, 'theme')
    if (typeof theme === 'string') return { error: theme }
    patch.fonts = theme.fonts
    patch.colors = theme.colors
    done.push(`theme ${theme.name}`)
  }
  if (input.themeFonts !== undefined) {
    const fonts = pick(access.fontPresets(), input.themeFonts, 'themeFonts')
    if (typeof fonts === 'string') return { error: fonts }
    patch.fonts = fonts.fonts
    done.push(
      `theme fonts ${fonts.name} (headings ${fonts.fonts.major}, body ${fonts.fonts.minor})`,
    )
  }
  if (input.themeColors !== undefined) {
    const colors = pick(access.colorPresets(), input.themeColors, 'themeColors')
    if (typeof colors === 'string') return { error: colors }
    patch.colors = colors.colors
    done.push(`theme colors ${colors.name}`)
  }
  if (done.length === 0) return { error: 'give pageColor, theme, themeFonts or themeColors' }
  access.set(patch)
  return { output: `Design updated: ${done.join('; ')}.` }
}
