// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Page Layout › Themes / Colors / Fonts on an opened file, through the real
// handlePageLayoutCommand and applyWorkbookTheme: the schemes are journaled for the save's
// theme rewrite (the save request's themeState) and the cells whose style carries theme
// provenance re-resolve at once (docs/spec/sheets-agent.md, set_theme).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { handleSave } from '../src/renderer/save-actions'
import { t } from '../src/renderer/i18n/locale'
import { applyTint, COLOR_SCHEMES, FONT_SCHEMES, THEME_PRESETS } from '../src/renderer/themes'
import type { WorkbookCellStyle } from '../src/shared/desktop-api'
import { ribbonOpsFixture, settle } from './ribbon-ops-harness'

const fixtures: ReturnType<typeof ribbonOpsFixture>[] = []
type Fixture = ReturnType<typeof ribbonOpsFixture>

const OFFICE = COLOR_SCHEMES.find((entry) => entry.id === 'office')!
const EMBER = COLOR_SCHEMES.find((entry) => entry.id === 'ember')!
const GEORGIA = FONT_SCHEMES.find((entry) => entry.id === 'georgia')!

const style = (patch: Partial<WorkbookCellStyle>): WorkbookCellStyle => ({
  bold: false,
  italic: false,
  underline: false,
  strikethrough: false,
  wrapText: false,
  diagonalUp: false,
  diagonalDown: false,
  ...patch,
})

/** The file's styles: 0 = accent1 fill at tint 0.4, minor-scheme font; 1 = a plain red fill. */
const FILE_STYLES = [
  style({
    fillColor: applyTint(OFFICE.values[4]!, 0.4),
    fillColorTheme: 4,
    fillColorTint: 0.4,
    fontFamily: 'Calibri',
    fontScheme: 'minor',
  }),
  style({ fillColor: '#FF0000' }),
]

const saveWorkbookEdits = vi.fn()
const readWorkbookRange = vi.fn()

beforeEach(() => {
  saveWorkbookEdits.mockReset().mockResolvedValue({})
  // The repaint after a theme change reloads the visible range from the file:
  // A1 has the theme-provenance style, B1 the plain one.
  readWorkbookRange.mockReset().mockImplementation(async () => ({
    cells: [
      { row: 0, column: 0, value: 'themed', styleIndex: 0 },
      { row: 0, column: 1, value: 'plain', styleIndex: 1 },
    ],
    rows: [],
    merges: [],
    hyperlinks: [],
    conditionalRules: [],
    autoFilter: null,
    dataValidations: [],
    sheetProtection: null,
    indexedThroughRow: 39,
    indexingComplete: true,
  }))
  Object.assign(window, { desktopApi: { saveWorkbookEdits, readWorkbookRange } })
})
afterEach(() => {
  fixtures.splice(0).forEach((entry) => entry.dispose())
})

/** An opened file with a theme part (Office colours and fonts) and the styles above. */
function themed(withFonts = true): Fixture {
  const f = ribbonOpsFixture()
  fixtures.push(f)
  const file = f.state.file as unknown as Record<string, unknown>
  file.themeColors = [...OFFICE.values]
  if (withFonts) file.themeFonts = { major: 'Calibri Light', minor: 'Calibri' }
  file.styles = FILE_STYLES
  f.select('A1')
  return f
}

/** The theme part the save rewrites (null: the theme is left alone). */
async function savedTheme(f: Fixture): Promise<unknown> {
  saveWorkbookEdits.mockClear()
  await handleSave({
    univerRef: f.refs.univerRef,
    lazyWorkbookRef: f.refs.lazyWorkbookRef,
    setMessage: () => {},
  })
  const request = saveWorkbookEdits.mock.calls.at(-1)?.[0] as { themeState?: unknown } | undefined
  return request?.themeState ?? null
}

const fill = (f: Fixture, a1: string) => f.sheet().getRange(a1).getBackground()

describe('Page Layout themes on an opened file', () => {
  it('page-layout:theme:<id> applies the preset colours and fonts to the model, the grid and the save', async () => {
    const f = themed()
    const ember = THEME_PRESETS.find((entry) => entry.id === 'ember')!
    await f.run('page-layout:theme:ember')
    await settle()
    expect(f.state.file.themeColors).toEqual(EMBER.values)
    expect(f.state.file.themeFonts).toEqual({ major: ember.fonts.major, minor: ember.fonts.minor })
    // the theme-provenance style re-resolved against the new accent1; the plain one did not
    const restyled = applyTint(EMBER.values[4]!, 0.4)
    expect(f.state.file.styles[0]).toMatchObject({
      fillColor: restyled,
      fontFamily: ember.fonts.minor,
    })
    expect(f.state.file.styles[1]).toBe(FILE_STYLES[1])
    expect(fill(f, 'A1').toUpperCase()).toBe(restyled)
    expect(fill(f, 'B1').toUpperCase()).toBe('#FF0000')
    expect(f.messages.at(-1)).toBe(t('appThemeApplied', { name: 'Ember' }))
    expect(await savedTheme(f)).toEqual({
      colors: { name: 'Ember', values: EMBER.values },
      fonts: { name: ember.fonts.name, major: ember.fonts.major, minor: ember.fonts.minor },
    })
  })

  it('page-layout:theme-colors:<id> changes only the colours, restyles the cells and saves them', async () => {
    const f = themed()
    await f.run('page-layout:theme-colors:ember')
    await settle()
    expect(f.state.file.themeColors).toEqual(EMBER.values)
    expect(f.state.file.themeFonts).toEqual({ major: 'Calibri Light', minor: 'Calibri' })
    expect(fill(f, 'A1').toUpperCase()).toBe(applyTint(EMBER.values[4]!, 0.4))
    expect(await savedTheme(f)).toEqual({ colors: { name: 'Ember', values: EMBER.values } })
  })

  it('page-layout:theme-fonts:<id> changes only the major and minor fonts and saves them', async () => {
    const f = themed()
    await f.run('page-layout:theme-fonts:georgia')
    await settle()
    expect(f.state.file.themeColors).toEqual(OFFICE.values)
    expect(f.state.file.themeFonts).toEqual({ major: 'Georgia', minor: 'Georgia' })
    expect(f.state.file.styles[0]?.fontFamily).toBe('Georgia')
    expect(f.sheet().getRange('A1').getFontFamily()).toBe('Georgia')
    expect(f.messages.at(-1)).toBe(t('appThemeApplied', { name: GEORGIA.name }))
    expect(await savedTheme(f)).toEqual({
      fonts: { name: 'Georgia', major: 'Georgia', minor: 'Georgia' },
    })
  })

  it('page-layout:theme-fonts on a theme without a font scheme says so and journals nothing', async () => {
    const f = themed(false)
    await f.run('page-layout:theme-fonts:georgia')
    expect(f.messages.at(-1)).toBe(t('appThemeNeedsThemePart'))
    expect(f.state.editJournal.theme).toEqual({})
    expect(await savedTheme(f)).toBeNull()
  })

  it('page-layout:theme on a workbook without a theme part says so and changes nothing', async () => {
    const f = ribbonOpsFixture()
    fixtures.push(f)
    f.select('A1')
    await f.run('page-layout:theme:ember')
    expect(f.messages.at(-1)).toBe(t('appThemeNeedsThemePart'))
    expect(f.state.editJournal.theme).toEqual({})
  })

  it('an unknown theme id does nothing', async () => {
    const f = themed()
    await f.run('page-layout:theme:no-such-theme')
    await f.run('page-layout:theme-colors:no-such-colors')
    expect(f.state.file.themeColors).toEqual(OFFICE.values)
    expect(f.messages).toEqual([])
  })
})
