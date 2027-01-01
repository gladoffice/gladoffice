// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Page Layout, Formulas, Data, Review and View tabs of the ribbon (../commands.ts).
import { SHEETS_TRANSLATE_LANGUAGES } from '@gladoffice/ai-web/agent-panel-sheets-presets'
import { canAskAi, translatesHere } from '@gladoffice/platform/ai-mode'
import type { MenuOption } from '@gladoffice/ui/svelte/menu'
import { COLOR_SCHEMES, FONT_SCHEMES, THEME_PRESETS } from '../../renderer/themes'
import { paperName, PAPER_SIZES } from '../../renderer/paper-sizes'
import type { ChromeKey } from '../i18n'
import {
  type RibbonContext,
  type SelectMenu,
  type RibbonTab,
  check,
  options,
  large,
  largeMenu,
  row,
  rowMenu,
  box,
  select,
  autoSumOptions,
  FUNCTION_CATEGORIES,
} from './model'

// ---- Page Layout --------------------------------------------------------------

const fitSelect = (axis: 'width' | 'height'): SelectMenu => {
  const current = (c: RibbonContext) =>
    String((axis === 'width' ? c.s.pageLayout.fitToWidth : c.s.pageLayout.fitToHeight) ?? 0)
  const fitOptions = (c: RibbonContext): MenuOption[] => [
    { value: '0', label: c.t('appFitAutomaticOption') },
    ...[1, 2, 3, 4, 5].map((pages) => ({
      value: String(pages),
      label: c.t(pages === 1 ? 'appFitPage1' : 'appFitPagesN', { count: pages }),
    })),
  ]
  return select(
    axis === 'width' ? 'appWidth' : 'appHeight',
    axis === 'width' ? 'appWidth' : 'appHeight',
    fitOptions,
    (value) => `page-layout:fit-${axis}:${value}`,
    {
      values: true,
      value: current,
      text: (c) => fitOptions(c).find((option) => option.value === current(c))?.label ?? current(c),
    },
  )
}

export const PAGE_LAYOUT: RibbonTab = {
  id: 'Page Layout',
  label: 'appTabPageLayout',
  groups: () => [
    {
      label: 'appGroupThemes',
      items: [
        largeMenu(
          'appGroupThemes',
          '🎨',
          'appThemesTitle',
          () =>
            THEME_PRESETS.map((preset) => ({
              value: `page-layout:theme:${preset.id}`,
              label: preset.name,
            })),
          { values: true },
        ),
        box('row-stack', [
          rowMenu(
            'appColors',
            '▤',
            'appThemeColorsTitle',
            () =>
              COLOR_SCHEMES.map((scheme) => ({
                value: `page-layout:theme-colors:${scheme.id}`,
                label: scheme.name,
              })),
            { values: true },
          ),
          rowMenu(
            'appFonts',
            'A',
            'appThemeFontsTitle',
            () =>
              FONT_SCHEMES.map((scheme) => ({
                value: `page-layout:theme-fonts:${scheme.id}`,
                label: scheme.name,
              })),
            { values: true },
          ),
        ]),
      ],
    },
    {
      label: 'appGroupPageSetup',
      items: [
        largeMenu(
          'appMargins',
          '⿴',
          (c) =>
            c.t('appMarginsTitle', {
              value: c.t(
                c.s.pageLayout.margins ? MARGIN_LABELS[c.s.pageLayout.margins] : 'appAsSavedInFile',
              ),
            }),
          (c) =>
            Object.entries(MARGIN_LABELS).map(([margins, label]) => ({
              value: `page-layout:margins:${margins}`,
              label: c.t(label),
            })),
        ),
        largeMenu(
          'appOrientationLabel',
          '⤢',
          (c) =>
            c.t('appOrientationTitle', {
              value: c.s.pageLayout.orientation
                ? c.t(c.s.pageLayout.orientation === 'portrait' ? 'appPortrait' : 'appLandscape')
                : c.t('appAsSavedInFile'),
            }),
          (c) =>
            options(c, [
              ['page-layout:orientation:portrait', 'appPortrait'],
              ['page-layout:orientation:landscape', 'appLandscape'],
            ]),
        ),
        largeMenu(
          'appSizeLabel',
          '▭',
          'appPaperSizeTitle',
          (c) =>
            PAPER_SIZES.map(([code]) => ({
              value: `page-layout:paper:${code}`,
              label: paperName(code, c.t),
            })),
          { values: true },
        ),
        largeMenu(
          'appPrintArea',
          '⬚',
          (c) =>
            c.s.pageLayout.printArea
              ? c.t('appPrintAreaTitle', { area: c.s.pageLayout.printArea })
              : c.t('appPrintAreaFromSelection'),
          (c) =>
            options(c, [
              ['page-layout:print-area:set', 'appSetPrintArea'],
              ['page-layout:print-area:clear', 'appClearPrintArea'],
            ]),
        ),
        largeMenu('appBreaks', '┆', 'appBreaksTitle', (c) =>
          options(c, [
            ['page-layout:breaks:insert', 'appInsertPageBreak'],
            ['page-layout:breaks:remove', 'appRemovePageBreak'],
            ['page-layout:breaks:reset', 'appResetAllPageBreaks'],
          ]),
        ),
        largeMenu(
          'appPrintTitlesLabel',
          '▤',
          (c) =>
            c.s.pageLayout.printTitles
              ? c.t('appPrintTitlesTitle', { rows: c.s.pageLayout.printTitles })
              : c.t('appPrintTitlesHint'),
          (c) =>
            options(c, [
              ['page-layout:print-titles:first-row', 'appRepeatRow1'],
              ['page-layout:print-titles:selection', 'appRepeatSelectedRows'],
              ['page-layout:print-titles:clear', 'appClearPrintTitles'],
            ]),
        ),
      ],
    },
    {
      label: 'appGroupScaleToFit',
      items: [box('row-stack', [fitSelect('width'), fitSelect('height')])],
    },
    {
      label: 'appGroupSheetOptions',
      items: [
        {
          kind: 'checks',
          head: 'appGridlines',
          items: [
            {
              id: 'toggle-gridlines:sheet-options',
              label: 'appViewCheck',
              tip: 'appGridlines',
              checked: (c) => c.s.pageLayout.showGridlines,
              command: 'toggle-gridlines',
            },
            {
              id: 'page-layout:print-gridlines',
              label: 'appPrintCheck',
              tip: 'appPrintGridlinesTitle',
              checked: (c) => c.s.pageLayout.printGridlines === true,
              command: (c) =>
                `page-layout:print-gridlines:${c.s.pageLayout.printGridlines ? '0' : '1'}`,
            },
          ],
        },
        {
          kind: 'checks',
          head: 'appHeadings',
          items: [
            {
              id: 'toggle-headings:sheet-options',
              label: 'appViewCheck',
              tip: 'appHeadings',
              checked: (c) => c.s.pageLayout.showHeadings,
              command: 'toggle-headings',
            },
            {
              id: 'page-layout:print-headings',
              label: 'appPrintCheck',
              tip: 'appPrintHeadingsTitle',
              checked: (c) => c.s.pageLayout.printHeadings === true,
              command: (c) =>
                `page-layout:print-headings:${c.s.pageLayout.printHeadings ? '0' : '1'}`,
            },
          ],
        },
      ],
    },
  ],
}

const MARGIN_LABELS = {
  normal: 'appMarginNormal',
  wide: 'appMarginWide',
  narrow: 'appMarginNarrow',
} as const satisfies Record<string, ChromeKey>

export const LEGEND_LABELS = {
  right: 'appChartElLegendRight',
  top: 'appChartElLegendTop',
  bottom: 'appChartElLegendBottom',
  left: 'appChartElLegendLeft',
  none: 'appChartElLegendNone',
} as const satisfies Record<string, ChromeKey>

// ---- Formulas -----------------------------------------------------------------

export const FORMULAS: RibbonTab = {
  id: 'Formulas',
  label: 'appTabFormulas',
  groups: () => [
    {
      label: 'appGroupFunctionLibrary',
      items: [
        large('appInsertFunction', 'appBrowseCatalog', 'ƒx', 'insert-function-open'),
        largeMenu('appAutoSum', 'Σ', 'appAutoSumTitle', autoSumOptions, {
          id: 'appAutoSum:formulas',
          pick: (value) => `autofn:${value}`,
        }),
        ...FUNCTION_CATEGORIES.map(([label, glyph, category]) =>
          large(
            label,
            category === 'All' ? 'appBrowseCatalog' : 'appBrowseCatalogFiltered',
            glyph,
            `insert-function-open:${category}`,
            { caret: true },
          ),
        ),
      ],
    },
    {
      label: 'appGroupDefinedNames',
      items: [
        large('appNameManager', 'appNameManagerDetail', '🏷', 'name-manager-open'),
        box('row-stack', [
          {
            ...row('appDefineName', '🏷', 'appDefineName', 'name-manager-open'),
            id: 'name-manager-open:define',
            caret: true,
          },
          rowMenu(
            'appUseInFormula',
            'ƒ',
            'appUseInFormulaTitle',
            (c) => {
              const names = c.formulaNames()
              return names.length > 0
                ? names.map((name) => ({ value: `use-in-formula:${name}`, label: name }))
                : [{ value: 'name-manager-open', label: c.t('appNoNamesYet') }]
            },
            { values: true },
          ),
          rowMenu('appCreateFromSelection', '⊞', 'appCreateFromSelectionTitle', (c) =>
            options(c, [
              ['create-names:top', 'appCreateNamesTopRow'],
              ['create-names:left', 'appCreateNamesLeftCol'],
            ]),
          ),
        ]),
      ],
    },
    {
      label: 'appGroupFormulaAuditing',
      items: [
        box('row-stack', [
          row('appTracePrecedents', '⇢', 'appTracePrecedentsTitle', 'trace-precedents'),
          row('appTraceDependents', '⇠', 'appTraceDependentsTitle', 'trace-dependents'),
          row('appRemoveArrows', '⌫', 'appRemoveArrowsTitle', 'remove-arrows'),
        ]),
        large('appShowFormulas', 'appShowFormulasDetail', 'ƒ', 'toggle-show-formulas'),
        large('appErrorChecking', 'appErrorCheckingDetail', '⚠', 'error-checking'),
        large('appWatchWindow', 'appWatchWindowDetail', '👓', 'watch-window'),
      ],
    },
    {
      label: 'appGroupCalculation',
      items: [
        largeMenu('appCalculationOptions', '🧮', 'appCalculationOptionsTitle', (c) => [
          { value: 'calc-mode:auto', label: c.t('appCalcAuto') + check(!c.s.calcManual) },
          { value: 'calc-mode:manual', label: c.t('appCalcManual') + check(c.s.calcManual) },
        ]),
        box('row-stack', [
          row('appCalculateNow', '⟳', 'appCalculateNowTitle', 'calculate-now'),
          row('appCalculateSheet', '▦', 'appCalculateSheetTitle', 'calculate-sheet'),
        ]),
      ],
    },
  ],
}

// ---- Data ---------------------------------------------------------------------

export const DATA: RibbonTab = {
  id: 'Data',
  label: 'appTabData',
  groups: () => [
    {
      label: 'appPivotTable',
      items: [
        large('appPivotTable', 'appOoxmlPivot', '⊞', 'pivot-open', { id: 'pivot-open:data' }),
        large(
          'appRefresh',
          (c) => c.t(c.s.selectionInPivot ? 'appRefreshHintIn' : 'appRefreshHintOut'),
          '⟳',
          'pivot-refresh',
        ),
      ],
    },
    {
      label: 'appGroupGetData',
      items: [
        box('row-stack', [
          row('appFromTextCsv', '🗎', 'appFromTextCsvTitle', 'import-csv'),
          {
            ...row('appCsvReopenAs', '↻', 'appCsvReopenAsTitle', 'csv-reopen-open'),
            disabled: (c) => c.s.csvDelimiter === null,
          },
          row('appMergeWorkbooks', '⧉', 'appMergeWorkbooksTip', 'merge-workbooks'),
        ]),
        box('row-stack', [row('appRefreshAll', '⟳', 'appRefreshAllTitle', 'refresh-all')]),
      ],
    },
    {
      label: 'appGroupSortFilter',
      items: [
        largeMenu('appSort', '⇅', 'appSortSelectionTitle', (c) =>
          options(c, [
            ['sort:asc', 'appSortAToZ'],
            ['sort:desc', 'appSortZToA'],
            ['sort-custom-open', 'appCustomSort'],
          ]),
        ),
        large('appFilter', 'appFilterToggleDetail', '▽', 'filter-toggle'),
        box('row-stack', [
          row('appClear', '⊘', 'appClearFilterTitle', 'filter-clear'),
          row('appReapply', '↻', 'appReapplyTitle', 'filter-reapply'),
          row('appAdvanced', '▽', 'appAdvancedFilterTitle', 'filter-advanced'),
        ]),
      ],
    },
    {
      label: 'appGroupDataTools',
      items: [
        largeMenu('appTextToColumns', '⇶', 'appTextToColumnsTitle', (c) =>
          options(c, [
            ['text-to-columns:2', 'appSplitByComma'],
            ['text-to-columns:4', 'appSplitBySemicolon'],
            ['text-to-columns:8', 'appSplitBySpace'],
            ['text-to-columns:1', 'appSplitByTab'],
          ]),
        ),
        large('appFlashFill', 'appFlashFillDetail', '⚡', 'flash-fill'),
        large('appRemoveDuplicates', 'appInSelection', '⧉', 'remove-duplicates-open'),
        large('appDataValidation', 'appRulesPanel', '✓', 'dv-open', { caret: true }),
        large('appConsolidate', 'appCombineRanges', '⊕', 'consolidate-open'),
      ],
    },
    {
      label: 'appGroupForecast',
      items: [
        largeMenu('appWhatIfAnalysis', '❔', 'appWhatIfTitle', (c) =>
          options(c, [['goal-seek-open', 'appGoalSeek']]),
        ),
      ],
    },
    {
      label: 'appGroupOutline',
      items: [
        largeMenu('appOutlineGroup', '⊟', 'appOutlineGroupTitle', (c) =>
          options(c, [
            ['outline-group:rows', 'appGroupRows'],
            ['outline-group:cols', 'appGroupCols'],
            ['outline-hide-detail:rows', 'appHideDetailRows'],
            ['outline-hide-detail:cols', 'appHideDetailCols'],
          ]),
        ),
        largeMenu('appOutlineUngroup', '⊞', 'appOutlineUngroupTitle', (c) =>
          options(c, [
            ['outline-ungroup:rows', 'appUngroupRows'],
            ['outline-ungroup:cols', 'appUngroupCols'],
            ['outline-show-detail:rows', 'appShowDetailRows'],
            ['outline-show-detail:cols', 'appShowDetailCols'],
          ]),
        ),
        large('appSubtotal', 'appSubtotalDetail', '∑', 'subtotal-open'),
      ],
    },
  ],
}

// ---- Review -------------------------------------------------------------------

export const REVIEW: RibbonTab = {
  id: 'Review',
  label: 'appTabReview',
  groups: () => [
    {
      label: 'appGroupProofing',
      items: [
        large('appWorkbookStatsLabel', 'appSheetsCellsFormulas', '🧮', 'workbook-statistics'),
        large('appCheckAccessibility', 'appCheckAccessibilityDetail', '♿', 'check-accessibility'),
      ],
    },
    {
      label: 'appGroupLanguage',
      items: [
        largeMenu(
          'appTranslate',
          '文',
          ({ t, aiAvailable }) => t(aiAvailable ? 'appTranslateTitle' : 'appTranslateDocument'),
          ({ t, aiAvailable }) => [
            ...(aiAvailable ? SHEETS_TRANSLATE_LANGUAGES : []).map((language) => ({
              value: language,
              label: language,
            })),
            ...(translatesHere() || canAskAi()
              ? [{ value: 'document', label: t('appTranslateDocument') }]
              : []),
          ],
          {
            ai: translatesHere() ? 'partly' : true,
            values: true,
            pick: (value) => (value === 'document' ? 'translate-document-open' : `ai-run:${value}`),
          },
        ),
      ],
    },
    {
      label: 'appGroupComments',
      items: [
        large('appNewComment', 'appNewCommentDetail', '🗨', 'note-open'),
        large('appDeleteLabel', 'appNoteAtSelection', '🗑', 'note-delete'),
        box('row-stack', [
          row('appPrevious', '←', 'appNotePrevTitle', 'note-prev'),
          row('appNext', '→', 'appNoteNextTitle', 'note-next'),
          row('appShowComments', '🗨', 'appShowCommentsTitle', 'note-show-toggle'),
        ]),
      ],
    },
    {
      label: 'appGroupNotes',
      items: [
        large('appGroupNotes', 'appNotesDetail', '🗨', 'note-open', {
          id: 'note-open:notes',
          caret: true,
        }),
      ],
    },
    {
      label: 'appGroupProtection',
      items: [
        large(
          (c) => c.t(c.s.sheetProtected ? 'appUnprotectSheet' : 'appProtectSheet'),
          (c) => c.t(c.s.sheetProtected === null ? 'appOpenFileFirst' : 'appNoPassword'),
          (c) => (c.s.sheetProtected ? '🔓' : '🔒'),
          'sheet-protect',
        ),
        large(
          (c) => c.t(c.s.workbookProtected ? 'appUnprotectWorkbook' : 'appProtectWorkbook'),
          (c) =>
            c.t(c.s.workbookProtected === null ? 'appOpenFileFirst' : 'appProtectWorkbookTitle'),
          (c) => (c.s.workbookProtected ? '🔓' : '🔐'),
          'workbook-protect',
        ),
        large('appAllowEditRanges', 'appAllowEditRangesTitle', '⬚', 'allow-edit-ranges-open'),
      ],
    },
  ],
}

// ---- View ---------------------------------------------------------------------

export const VIEW: RibbonTab = {
  id: 'View',
  label: 'appTabView',
  groups: () => [
    {
      label: 'appGroupWorkbookViews',
      items: [
        large('appNormalView', 'appCurrentViewTitle', '▦', normalView, {
          id: 'view:normal',
          active: (c) => c.s.pageLayout.pageBreakPreview !== true,
        }),
        large('appPageBreakPreview', 'appPageBreakPreviewTitle', '┆', pageBreakView, {
          id: 'view:page-break-preview',
          active: (c) => c.s.pageLayout.pageBreakPreview === true,
        }),
      ],
    },
    {
      label: 'appGroupShow',
      items: [
        {
          kind: 'checks',
          items: [
            {
              label: 'appGridlines',
              tip: 'appGridlines',
              checked: (c) => c.s.pageLayout.showGridlines,
              command: 'toggle-gridlines',
            },
            {
              label: 'appFormulaBar',
              tip: 'appFormulaBar',
              checked: (c) => c.s.formulaBarVisible,
              command: 'toggle-formula-bar',
            },
            {
              label: 'appHeadings',
              tip: 'appHeadings',
              checked: (c) => c.s.pageLayout.showHeadings,
              command: 'toggle-headings',
            },
            {
              label: 'appCrossHighlight',
              tip: 'appCrossHighlight',
              checked: (c) => c.s.crossHighlightVisible,
              command: 'toggle-cross-highlight',
            },
          ],
        },
      ],
    },
    {
      label: 'appZoomLabel',
      items: [
        // the presets, then the Zoom dialog (docs/spec/editors.md, Zoom group)
        largeMenu(
          'appZoomLabel',
          '🔍',
          'appZoomSheetTitle',
          (c) => [
            ...[50, 75, 100, 125, 150, 200].map((percent) => ({
              value: `zoom:${percent}`,
              label: `${percent}%`,
            })),
            { value: 'zoom-open', label: `${c.t('dlgZoomCustom')}…` },
          ],
          { values: true },
        ),
        large(() => '100%', 'appResetZoom', '⊙', 'zoom-reset'),
        large('appZoomToSelection', 'appZoomToSelectionDetail', '⌖', 'zoom-to-selection'),
      ],
    },
    {
      label: 'appGroupWindow',
      items: [
        largeMenu('appFreezePanes', '❄', 'appFreezeTitle', (c) =>
          options(c, [
            ['freeze-here', 'appFreezeAtSelection'],
            ['freeze-top-row', 'appFreezeTopRow'],
            ['freeze-first-col', 'appFreezeFirstCol'],
            ['unfreeze', 'appUnfreeze'],
          ]),
        ),
      ],
    },
  ],
}

/** View switches toggle the preview, so each runs only when it would change the view. */
export function normalView(c: RibbonContext): string | null {
  return c.s.pageLayout.pageBreakPreview === true ? 'toggle-page-break-preview' : null
}
export function pageBreakView(c: RibbonContext): string | null {
  return c.s.pageLayout.pageBreakPreview === true ? null : 'toggle-page-break-preview'
}
