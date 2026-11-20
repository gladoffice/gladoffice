// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Home and Insert tabs of the ribbon (../commands.ts).
import { platformShortcuts } from '@gladoffice/i18n'
import {
  accountingStyle,
  COMMA_STYLE,
  PERCENT_STYLE,
  RIBBON_CURRENCY_SYMBOL,
} from '../../renderer/excel-format-shortcuts'
import type { ChromeKey } from '../i18n'
import { ICONS } from '../icons'
import {
  type RibbonTab,
  options,
  large,
  largeMenu,
  row,
  rowMenu,
  tool,
  box,
  select,
  autoSumOptions,
  AI_CHECK_ICON,
  AI_ANALYZE_ICON,
} from './model'

// ---- Home -------------------------------------------------------------------

export const HOME: RibbonTab = {
  id: 'Home',
  label: 'appTabHome',
  groups: () => [
    {
      label: 'appGroupAiAssistant',
      items: [
        {
          kind: 'ai-button',
          label: 'appGroupAiAssistant',
          tip: 'aiOpenAssistant',
          icon: ICONS.aiMark,
          run: 'toggle',
        },
        {
          kind: 'ai-button',
          label: 'aiCheckBtn',
          tip: 'aiCheckBtn',
          icon: AI_CHECK_ICON,
          run: 'sheets.check',
        },
        {
          kind: 'ai-button',
          label: 'aiAnalyzeBtn',
          tip: 'aiAnalyzeBtn',
          icon: AI_ANALYZE_ICON,
          run: 'sheets.analyze',
        },
      ],
    },
    {
      label: 'appGroupClipboard',
      items: [
        { kind: 'large', label: 'appPaste', tip: 'appPasteTitle', glyph: '📋', command: 'paste' },
        largeMenu('appPasteSpecial', '📑', 'appPasteSpecialTitle', (c) =>
          options(c, [
            ['paste-special:value', 'appPasteValuesOnly'],
            ['paste-special:formula', 'appPasteFormulasOnly'],
            ['paste-special:format', 'appPasteFormattingOnly'],
            ['paste-special:col-width', 'appPasteColWidths'],
            ['paste-special:besides-border', 'appPasteExceptBorders'],
          ]),
        ),
        box('tool-stack', [
          tool('appCutTitle', '✂', 'cut'),
          tool('appCopyTitle', '⧉', 'copy'),
          tool(
            'appFormatPainter',
            '🖌',
            (_c, event) =>
              (event?.detail ?? 0) >= 2 ? 'format-painter:dblclick' : 'format-painter',
            { tip: 'appFormatPainterTip', active: (c) => c.s.formatPainterActive },
          ),
        ]),
      ],
    },
    {
      label: 'appGroupFont',
      items: [
        box('ribbon-rows', [
          box('inline-tools', [
            { kind: 'widget', widget: 'font-family' },
            { kind: 'widget', widget: 'font-size' },
            tool('appIncreaseFontSize', 'A↑', 'font-size-step:1'),
            tool('appDecreaseFontSize', 'A↓', 'font-size-step:-1'),
          ]),
          box('inline-tools', [
            tool('appBold', '', 'bold', {
              markup: '<b>B</b>',
              active: (c) => c.s.selectionFormat?.bold === true,
            }),
            tool('appItalic', '', 'italic', {
              markup: '<em>I</em>',
              active: (c) => c.s.selectionFormat?.italic === true,
            }),
            tool('appUnderline', '', 'underline', {
              markup: '<u>U</u>',
              active: (c) => c.s.selectionFormat?.underline === true,
            }),
            tool('appDoubleUnderline', '', 'underline:double', {
              markup: '<u style="text-decoration-style: double">D</u>',
            }),
            tool('appStrikethrough', '', 'strike', {
              markup: '<s>S</s>',
              active: (c) => c.s.selectionFormat?.strike === true,
            }),
            { kind: 'widget', widget: 'font-color' },
            { kind: 'widget', widget: 'fill-color' },
            select(
              'appBorders',
              'appBorders',
              (c) => [
                { value: 'all', label: c.t('appBorderAll'), icon: ICONS.borderAll },
                { value: 'outer', label: c.t('appBorderOuter'), icon: ICONS.borderOuter },
                {
                  value: 'thick-outer',
                  label: c.t('appBorderThickOuter'),
                  icon: ICONS.borderThickOuter,
                },
                { value: 'top', label: c.t('appBorderTop'), icon: ICONS.borderTop },
                { value: 'bottom', label: c.t('appBorderBottom'), icon: ICONS.borderBottom },
                { value: 'left', label: c.t('appBorderLeft'), icon: ICONS.borderLeft },
                { value: 'right', label: c.t('appBorderRight'), icon: ICONS.borderRight },
                { value: 'none', label: c.t('appBorderNone'), icon: ICONS.borderNone },
              ],
              (value, c) => `border:${value}:${c.colors.border}`,
              { glyph: '⊡', text: 'appBorders' },
            ),
            { kind: 'widget', widget: 'border-color' },
          ]),
        ]),
      ],
    },
    {
      label: 'appGroupAlignment',
      items: [
        box('ribbon-rows', [
          box('inline-tools alignment-tools', [
            tool('appTopAlign', '⤒', 'valign:top'),
            tool('appMiddleAlign', '↕', 'valign:middle'),
            tool('appBottomAlign', '⤓', 'valign:bottom'),
            tool('dlgFcWrapText', '↩', 'wrap', {
              active: (c) => c.s.selectionFormat?.wrap === true,
            }),
            select(
              'dlgFcOrientation',
              'dlgFcOrientation',
              (c) =>
                options(c, [
                  ['45', 'appAngleCcw'],
                  ['-45', 'appAngleCw'],
                  ['vertical', 'appVerticalText'],
                  ['90', 'appRotateUp'],
                  ['-90', 'appRotateDown'],
                  ['0', 'appClearRotation'],
                ]),
              (value) => `rotate:${value}`,
              { glyph: '⤴' },
            ),
          ]),
          box('inline-tools alignment-tools', [
            tool('appAlignLeft', '≡', 'align:left'),
            tool('appAlignCenter', '≣', 'align:center'),
            tool('appAlignRight', '☰', 'align:right'),
            select(
              'appMergeCells',
              'appMergeCells',
              (c) =>
                options(c, [
                  ['center', 'appMergeCenter'],
                  ['across', 'appMergeAcross'],
                  ['cells', 'appMergeCells'],
                  ['unmerge', 'appUnmergeCells'],
                ]),
              (value) => `merge:${value}`,
              { glyph: '⇔', text: 'appMerge' },
            ),
          ]),
        ]),
      ],
    },
    {
      label: 'appGroupNumber',
      items: [
        box('ribbon-rows', [
          { kind: 'widget', widget: 'number-format' },
          box('inline-tools', [
            tool('appCurrency', '', `format:${accountingStyle(RIBBON_CURRENCY_SYMBOL)}`, {
              text: '$',
            }),
            tool('appPercentTitle', '', `format:${PERCENT_STYLE}`, { text: '%' }),
            tool('appThousands', '', `format:${COMMA_STYLE}`, { text: ',' }),
            tool('appIncreaseDecimal', '', 'decimal-inc', { text: '.0+' }),
            tool('appDecreaseDecimal', '', 'decimal-dec', { text: '.0−' }),
          ]),
        ]),
      ],
    },
    {
      label: 'appGroupStyles',
      items: [
        box('styles-stack', [
          {
            ...row('appConditionalFormatting', '▤', 'appConditionalFormatting', 'cf-open'),
            caret: true,
          },
          rowMenu(
            'appFormatAsTable',
            '▦',
            'appFormatAsTableTitle',
            (c) =>
              options(c, [
                ['TableStyleLight1', 'appTableStyleLight1'],
                ['TableStyleLight9', 'appTableStyleLight9'],
                ['TableStyleMedium2', 'appTableStyleMedium2'],
                ['TableStyleMedium4', 'appTableStyleMedium4'],
                ['TableStyleMedium7', 'appTableStyleMedium7'],
                ['TableStyleDark2', 'appTableStyleDark2'],
              ]),
            { button: true, values: true, pick: (value) => `format-as-table:${value}` },
          ),
          rowMenu(
            'appCellStyles',
            '🎨',
            'appCellStylesTitle',
            (c) =>
              options(c, [
                ['good', 'appStyleGood'],
                ['bad', 'appStyleBad'],
                ['neutral', 'appStyleNeutral'],
                ['input', 'appStyleInput'],
                ['output', 'appStyleOutput'],
                ['calculation', 'appStyleCalculation'],
                ['warning-text', 'appStyleWarningText'],
                ['title', 'appTitle'],
                ['heading-1', 'appStyleHeading1'],
                ['heading-2', 'appStyleHeading2'],
                ['total', 'appStyleTotal'],
                ['accent1-20', 'appStyleAccent120'],
                ['accent1-40', 'appStyleAccent140'],
                ['accent1', 'appStyleAccent1'],
              ]),
            { button: true, values: true, pick: (value) => `cell-style:${value}` },
          ),
        ]),
      ],
    },
    {
      label: 'appGroupCells',
      items: [
        box('ribbon-rows', [
          {
            ...row((c) => c.t('appFormatCells'), '🎨', 'appFormatCells', 'format-cells'),
            caret: true,
            kbd: '⌘1',
          },
          box('inline-tools cell-tools', [
            tool('appInsertRow', '⤒', 'insert-row-here'),
            tool('appDeleteRow', '⤓', 'delete-row-here'),
            tool('appInsertCol', '⇤', 'insert-col-here'),
            tool('appDeleteCol', '⇥', 'delete-col-here'),
            tool('appInsertCells', '⊞', 'insert-cells', { kbd: '⇧⌘=' }),
            tool('appDeleteCells', '⊟', 'delete-cells', { kbd: '⌘-' }),
            select(
              'appFormatMenu',
              'appFormatMenu',
              (c) => [
                { value: 'row-height-open', label: `${c.t('appRowHeight')}…` },
                { value: 'autofit-row-height', label: c.t('appAutoFitRowHeight') },
                { value: 'col-width-open', label: `${c.t('appColWidth')}…` },
                { value: 'autofit-col-width', label: c.t('appAutoFitColWidth') },
              ],
              (value) => value,
              { glyph: '⇳', text: 'appFormatMenu' },
            ),
          ]),
        ]),
      ],
    },
    {
      label: 'appGroupEditing',
      items: [
        box('ribbon-rows', [
          box('inline-tools', [
            select('appAutoSum', 'appAutoSumTitle', autoSumOptions, (value) => `autofn:${value}`, {
              glyph: 'Σ',
              text: 'appAutoSum',
            }),
            select(
              'appGroupSortFilter',
              'appGroupSortFilter',
              (c) =>
                options(c, [
                  ['sort:asc', 'appSortAToZ'],
                  ['sort:desc', 'appSortZToA'],
                  ['sort-custom-open', 'appCustomSort'],
                  ['filter-toggle', 'appFilter'],
                  ['filter-clear', 'appClearFilterTitle'],
                  ['filter-reapply', 'appReapplyTitle'],
                ]),
              (value) => value,
              { glyph: '⇅', text: 'appGroupSortFilter' },
            ),
            select(
              'appFillMenu',
              'appFillMenu',
              (c) =>
                options(c, [
                  ['down', 'appFillDown'],
                  ['right', 'appFillRight'],
                ]),
              (value) => `fill-${value}`,
              { glyph: '↓', text: 'appFillMenu' },
            ),
            select(
              'appClear',
              'appClear',
              (c) =>
                options(c, [
                  ['all', 'appClearAll'],
                  ['formats', 'appClearFormats'],
                  ['contents', 'appClearContents'],
                ]),
              (value) => `clear-${value}`,
              { glyph: '⌫', text: 'appClear' },
            ),
          ]),
          box('inline-tools', [
            tool('appFind', '🔍', 'find', { labeled: true, named: false, tip: 'appFindTitle' }),
            tool('appReplace', '⇄', 'replace', { labeled: true, named: false }),
            tool('appGoTo', '⌖', 'goto-open', {
              labeled: true,
              named: false,
              tip: (c) => `${c.t('appGoTo')} ${platformShortcuts('⌘G', c.lang)}`,
            }),
          ]),
        ]),
      ],
    },
  ],
}

// ---- Insert -----------------------------------------------------------------

const CHART_GRID: readonly (readonly [string, ChromeKey, string])[] = [
  ['column', 'appChartColumn', '▮▬'],
  ['bar', 'appChartBar', '▤'],
  ['line', 'appChartLine', '📈'],
  ['area', 'appChartTypeArea', '◪'],
  ['pie', 'appChartPie', '◔'],
  ['scatter', 'appChartScatter', '∴'],
  ['radar', 'appChartRadar', '✳'],
  ['doughnut', 'appChartDoughnut', '◍'],
  ['combo', 'appChartCombo', '𝄜'],
]

export const INSERT: RibbonTab = {
  id: 'Insert',
  label: 'appTabInsert',
  groups: () => [
    {
      label: 'appGroupTables',
      items: [
        large('appPivotTable', 'appFromSelection', '⊞', 'pivot-open'),
        large('appEditPivotTable', 'appChangeFields', '⊞', 'pivot-edit'),
        large('appTableBtn', 'appRealExcelTable', '▦', 'format-as-table'),
      ],
    },
    {
      label: 'appGroupIllustrations',
      items: [
        large('appPictures', 'appPictureTypes', '🖼', 'insert-picture'),
        box('row-stack', [
          { kind: 'widget', widget: 'shapes' },
          row('appIcons', '✧', 'appIcons', 'insert-icons'),
          row('appScreenshot', '⧉', 'appScreenshot', 'insert-screenshot'),
        ]),
      ],
    },
    {
      label: 'appGroupCheckbox',
      items: [large('appGroupCheckbox', 'appAtSelection', '☑', 'insert-checkbox')],
    },
    {
      label: 'appGroupCharts',
      items: [
        large('appRecommendedCharts', 'appFromSelection', '📊', 'recommended-charts-open'),
        box(
          'chart-grid',
          CHART_GRID.map(([type, label, glyph]) =>
            tool(
              (c) => c.t('appChartGridTitle', { type: c.t(label) }),
              glyph,
              `insert-chart:${type}`,
            ),
          ),
        ),
        largeMenu(
          'appPivotChart',
          '🗠',
          (c) => c.t(c.s.selectionInPivot ? 'appPivotChartHintIn' : 'appPivotChartHintOut'),
          (c) =>
            options(c, [
              ['insert-pivot-chart:column', 'appChartColumn'],
              ['insert-pivot-chart:bar', 'appChartBar'],
              ['insert-pivot-chart:line', 'appChartLine'],
              ['insert-pivot-chart:pie', 'appChartPie'],
              ['insert-pivot-chart:doughnut', 'appChartDoughnut'],
              ['insert-pivot-chart:radar', 'appChartRadar'],
            ]),
        ),
      ],
    },
    {
      label: 'appGroupSparklines',
      items: [
        largeMenu('appGroupSparklines', '〜', 'appSparklinesTitle', (c) =>
          options(c, [
            ['sparkline:line', 'appSparkLine'],
            ['sparkline:column', 'appSparkColumn'],
            ['sparkline:stacked', 'appSparkWinLoss'],
          ]),
        ),
      ],
    },
    {
      label: 'appGroupFilters',
      items: [
        box('row-stack', [
          row(
            'appSlicer',
            '▥',
            (c) => c.t(c.s.selectionInPivot ? 'appSlicerHintIn' : 'appSlicerHintOut'),
            'slicer-open',
          ),
          row(
            'appTimeline',
            '🕒',
            (c) => c.t(c.s.selectionInPivot ? 'appTimelineHintIn' : 'appTimelineHintOut'),
            'timeline-open',
          ),
        ]),
      ],
    },
    {
      label: 'appGroupLinks',
      items: [large('appLink', 'appAtSelection', '🔗', 'link-open')],
    },
    {
      label: 'appGroupComments',
      items: [
        large('appNewComment', 'appAtSelection', '🗨', 'note-open', { id: 'note-open:insert' }),
      ],
    },
    {
      label: 'appGroupText',
      items: [
        large('appTextBox', 'appAtSelection', 'A', 'insert-textbox'),
        large('appHeaderFooter', 'appPrintedPages', '🗎', 'header-footer-open'),
      ],
    },
    {
      label: 'appGroupSymbols',
      items: [
        box('row-stack', [
          row('appEquation', 'π', 'appEquation', 'insert-equation'),
          row('appSymbol', 'Ω', 'appSymbol', 'insert-symbol'),
        ]),
      ],
    },
  ],
}
