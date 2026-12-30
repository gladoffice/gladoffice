// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// Page Layout's theme pick, apart from the Page Layout commands (page-layout-actions.ts,
// which re-exports it): the AI op runs it at once, while the commands load with their
// first use, out of Sheets' first open (quality.md, Budgets).
import { recordThemeColors, recordThemeFonts } from './edit-journal'
import { rethemeStyles, type ThemeColorScheme, type ThemeFontScheme } from './themes'
import { loadVisibleRange } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { inOneStep } from './undo-batch'

/**
 * Page Layout › Themes / Colors / Fonts, shared by the ribbon and the AI op: records the
 * scheme(s) for the save (which rewrites the theme part) and re-resolves the styles that
 * carry theme provenance, so cells recolor now; charts and conditional formats follow on
 * the save's reopen. It is one undo step. A workbook without a theme part cannot take one; fonts apply only
 * where the theme has a rewritable font scheme.
 */
export function applyWorkbookTheme(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  state: LazyWorkbookState,
  pick: { colors?: ThemeColorScheme | undefined; fonts?: ThemeFontScheme | undefined },
): 'no-theme' | { name: string } {
  if (!state.file.themeColors || (pick.colors === undefined && !state.file.themeFonts)) {
    return 'no-theme'
  }
  const { colors } = pick
  // A theme without a rewritable fontScheme keeps its fonts: journaling
  // one would poison every subsequent save.
  const fonts = state.file.themeFonts ? pick.fonts : undefined
  const restyle = () => restyleForTheme(runtime, lazyWorkbookRef, state)
  const apply = () => {
    if (colors !== undefined) {
      recordThemeColors(state.editJournal, colors.name, colors.values)
      state.file.themeColors = [...colors.values]
    }
    if (fonts !== undefined) {
      recordThemeFonts(state.editJournal, fonts.name, fonts.major, fonts.minor)
      state.file.themeFonts = { major: fonts.major, minor: fonts.minor }
    }
    restyle()
  }
  inOneStep(runtime, state, apply, restyle)
  return { name: (colors ?? fonts)?.name ?? '' }
}

/** Re-resolves theme-provenance styles against the current palette and repaints. */
export function restyleForTheme(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  state: LazyWorkbookState,
): void {
  state.file.styles = rethemeStyles(
    state.file.styles,
    state.file.themeColors ?? [],
    state.file.themeFonts ?? null,
  )
  for (const loadedSheetId of [...state.loadedRanges.keys()]) {
    state.loadedRanges.delete(loadedSheetId)
    state.appliedRowKeys.delete(loadedSheetId)
  }
  const active = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  if (active) {
    // Silent repaint: this reload only re-applies the re-themed styles;
    // its async streaming progress would otherwise land after (and wipe)
    // the theme confirmation.
    void loadVisibleRange(runtime, lazyWorkbookRef, active, () => undefined)
  }
}
