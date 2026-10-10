// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: the Sheets ribbon (formerly ExcelShell.tsx) as one command registry
// that drives the Svelte toolbar, its menus and the keyboard shortcuts.
import { platformShortcuts } from '@gladoffice/i18n'
import {
  accountingStyle,
  COMMA_STYLE,
  PERCENT_STYLE,
  RIBBON_CURRENCY_SYMBOL,
} from '../renderer/excel-format-shortcuts'
import { COLOR_SCHEMES, FONT_SCHEMES, THEME_PRESETS } from '../renderer/themes'
import type { PivotEditSeed } from '../renderer/dialog-models'
import type { ChromeKey, Translate } from './i18n'
import { ICONS } from './icons'
import type { ChromeDialog, ChromeSnapshot } from './types'

/** What a registry entry may read to decide its label, state and command. */
export interface RibbonContext {
  readonly s: ChromeSnapshot
  readonly t: Translate
  /// The ribbon's current font, fill and border colours (chrome-local, like Excel).
  readonly colors: { readonly font: string; readonly fill: string; readonly border: string }
}

/** A label key, or a function of the context for labels that echo state. */
export type Label = ChromeKey | ((c: RibbonContext) => string)
/** The command a control runs; null runs nothing (e.g. Normal view while already normal). */
export type Command = string | ((c: RibbonContext, event?: MouseEvent) => string | null)

export interface MenuOption {
  readonly value: string
  readonly label: string
  /// Static SVG markup shown before the label (border menu).
  readonly icon?: string
}

interface Common {
  /// Hidden from the registry's rendering when false (contextual controls).
  readonly when?: (c: RibbonContext) => boolean
  /// Marks an AI control: hidden until a provider is configured.
  readonly ai?: boolean
}

/** Tall icon-over-label button. */
export interface LargeButton extends Common {
  readonly kind: 'large'
  readonly label: Label
  /// Second line of the ScreenTip and of the button; without one the tip is `tip`.
  readonly detail?: Label
  readonly tip?: Label
  readonly glyph: string | ((c: RibbonContext) => string)
  readonly command: Command
  readonly caret?: boolean
  readonly active?: (c: RibbonContext) => boolean
  readonly disabled?: (c: RibbonContext) => boolean
}

/** Tall button opening a menu of commands. Disabled, it reads as a large button with `detail`. */
export interface LargeMenu extends Common {
  readonly kind: 'large-menu'
  readonly label: Label
  readonly glyph: string
  readonly tip: Label
  readonly options: (c: RibbonContext) => MenuOption[]
  readonly pick?: (value: string, c: RibbonContext) => string | null
  readonly disabled?: (c: RibbonContext) => boolean
  readonly disabledDetail?: Label
}

/** Small glyph + label row inside a stack. */
export interface RowButton extends Common {
  readonly kind: 'row'
  readonly label: Label
  readonly glyph: string
  readonly tip: Label
  readonly command: Command
  readonly caret?: boolean
  readonly kbd?: string
}

/** Small row opening a menu; `button` styles it like a row button. */
export interface RowMenu extends Common {
  readonly kind: 'row-menu'
  readonly label: Label
  readonly glyph: string
  readonly tip: Label
  readonly options: (c: RibbonContext) => MenuOption[]
  readonly pick?: (value: string, c: RibbonContext) => string | null
  readonly button?: boolean
}

/** Compact button: a glyph, a short text or static markup. */
export interface ToolButton extends Common {
  readonly kind: 'tool'
  readonly label: Label
  readonly glyph?: string
  /// Static markup instead of a glyph (B, I, U … letterforms).
  readonly markup?: string
  /// Text instead of a glyph ($, %, .0+ …).
  readonly text?: string
  /// Visible label after the glyph ("labeled" tools: Find, Replace, Go To).
  readonly labeled?: boolean
  readonly command: Command
  readonly active?: (c: RibbonContext) => boolean
  /// Exposes `active` as aria-pressed (toggles such as the format painter).
  readonly pressed?: boolean
  readonly tip?: Label
  readonly kbd?: string
  /// Name it for assistive tech (aria-label); off for tools whose text names them.
  readonly named?: boolean
}

/** Combobox-looking menu trigger. */
export interface SelectMenu extends Common {
  readonly kind: 'select'
  readonly label: Label
  readonly tip: Label
  readonly glyph?: string
  /// Visible text after the glyph; omitted for glyph-only triggers.
  readonly text?: Label
  readonly options: (c: RibbonContext) => MenuOption[]
  readonly pick: (value: string, c: RibbonContext) => string | null
  /// The applied value (highlighted when the menu opens; '' for none).
  readonly value?: (c: RibbonContext) => string
  readonly wide?: boolean
}

export interface CheckItem {
  readonly label: Label
  readonly tip: Label
  readonly checked: (c: RibbonContext) => boolean
  readonly command: Command
}

/** Excel's check-box column (Sheet Options, Show). */
export interface Checks extends Common {
  readonly kind: 'checks'
  readonly head?: Label
  readonly items: readonly CheckItem[]
}

/** A layout box: row stacks, tool rows, the chart grid. */
export interface Box extends Common {
  readonly kind: 'box'
  readonly className: string
  readonly items: readonly RibbonItem[]
}

/** Controls with their own component: font boxes, colour tools, number format, shapes. */
export interface Widget extends Common {
  readonly kind: 'widget'
  readonly widget:
    | 'font-family'
    | 'font-size'
    | 'font-color'
    | 'fill-color'
    | 'border-color'
    | 'number-format'
    | 'shapes'
}

/** The AI assistant entries on Home (each hidden until a provider is configured). */
export interface AiButton extends Common {
  readonly kind: 'ai-button'
  readonly label: Label
  readonly tip: Label
  readonly icon: string
  /// 'toggle' opens or closes the AI panel; otherwise the prompt it sends.
  readonly run: 'toggle' | ChromeKey
}

export type RibbonItem =
  | LargeButton
  | LargeMenu
  | RowButton
  | RowMenu
  | ToolButton
  | SelectMenu
  | Checks
  | Box
  | Widget
  | AiButton

export interface RibbonGroup {
  readonly label: Label
  readonly items: readonly RibbonItem[]
  readonly ai?: boolean
}

export type RibbonTabId =
  'Home' | 'Insert' | 'Page Layout' | 'Formulas' | 'Data' | 'Review' | 'View' | 'Chart Design'

export interface RibbonTab {
  readonly id: RibbonTabId
  readonly label: ChromeKey
  /// Contextual tabs show only while their object is selected.
  readonly contextual?: (s: ChromeSnapshot) => boolean
  readonly groups: (c: RibbonContext) => readonly RibbonGroup[]
}

// ---------------------------------------------------------------------------

const check = (on: boolean): string => (on ? ' ✓' : '')
const options = (
  c: RibbonContext,
  entries: readonly (readonly [value: string, label: ChromeKey])[],
): MenuOption[] => entries.map(([value, label]) => ({ value, label: c.t(label) }))

const large = (
  label: Label,
  detail: Label,
  glyph: LargeButton['glyph'],
  command: Command,
  extra: Partial<LargeButton> = {},
): LargeButton => ({ kind: 'large', label, detail, glyph, command, ...extra })
const largeMenu = (
  label: Label,
  glyph: string,
  tip: Label,
  menu: (c: RibbonContext) => MenuOption[],
  extra: Partial<LargeMenu> = {},
): LargeMenu => ({ kind: 'large-menu', label, glyph, tip, options: menu, ...extra })
const row = (label: Label, glyph: string, tip: Label, command: Command): RowButton => ({
  kind: 'row',
  label,
  glyph,
  tip,
  command,
})
const rowMenu = (
  label: Label,
  glyph: string,
  tip: Label,
  menu: (c: RibbonContext) => MenuOption[],
  extra: Partial<RowMenu> = {},
): RowMenu => ({ kind: 'row-menu', label, glyph, tip, options: menu, ...extra })
const tool = (label: Label, glyph: string, command: Command, extra: Partial<ToolButton> = {}) =>
  ({ kind: 'tool', label, glyph, command, named: true, ...extra }) satisfies ToolButton
const box = (className: string, items: readonly RibbonItem[]): Box => ({
  kind: 'box',
  className,
  items,
})
const select = (
  label: Label,
  tip: Label,
  menu: (c: RibbonContext) => MenuOption[],
  pick: SelectMenu['pick'],
  extra: Partial<SelectMenu> = {},
): SelectMenu => ({ kind: 'select', label, tip, options: menu, pick, ...extra })

/** AutoSum's functions, shared by Home > Editing and Formulas. */
export const autoSumOptions = (c: RibbonContext): MenuOption[] =>
  options(c, [
    ['SUM', 'appFnSum'],
    ['AVERAGE', 'appFnAverage'],
    ['COUNT', 'appFnCountNumbers'],
    ['MAX', 'appFnMax'],
    ['MIN', 'appFnMin'],
  ])

/** Formulas > Function Library: each category opens Insert Function filtered to it. */
export const FUNCTION_CATEGORIES: readonly (readonly [ChromeKey, string, string])[] = [
  ['appFnCatRecentlyUsed', '🕘', 'All'],
  ['appFnCatFinancial', '$', 'Financial'],
  ['appFnCatLogical', '?', 'Logical'],
  ['appFnCatText', 'A', 'Text'],
  ['appFnCatDateTime', '🕐', 'Date & Time'],
  ['appFnCatLookup', '🔍', 'Lookup'],
  ['appFnCatMathTrig', 'θ', 'Math'],
  ['appFnCatMore', '⋯', 'All'],
]

/** Review > Translate targets, shown in their native names (never localized). */
const TRANSLATE_LANGUAGES = [
  'English',
  '简体中文',
  '繁體中文',
  '日本語',
  '한국어',
  'Español',
  'Français',
  'Deutsch',
  'Português',
  'Русский',
  'العربية',
] as const

const AI_CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.25C15.2802 3.25 18.75 6.71979 18.75 11C18.75 15.2802 15.2802 18.75 11 18.75C6.71979 18.75 3.25 15.2802 3.25 11C3.25 6.71979 6.71979 3.25 11 3.25Z"/><path d="M7.5 10.8235L9.64097 12.9645C9.93755 13.2611 10.4177 13.2634 10.7171 12.9697L14.7647 9"/><path d="M20 20.5L16.5 17"/></svg>'
const AI_ANALYZE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.88589 14.2073H8.48682"/><path d="M3.88589 19.0112H8.48682"/><path d="M3.88589 9.40369H11.692"/><path d="M3.88589 4.59998H19.1645"/><path d="M15.1995 10.5445C15.3784 10.0908 16.0206 10.0908 16.1996 10.5445L16.706 11.8286C17.0338 12.6598 17.6918 13.3178 18.523 13.6456L19.8071 14.1521C20.2608 14.331 20.2608 14.9732 19.8071 15.1522L18.523 15.6586C17.6918 15.9864 17.0338 16.6444 16.706 17.4756L16.1996 18.7597C16.0206 19.2134 15.3784 19.2134 15.1995 18.7597L14.693 17.4756C14.3652 16.6444 13.7072 15.9864 12.876 15.6586L11.592 15.1522C11.1382 14.9732 11.1382 14.331 11.592 14.1521L12.876 13.6456C13.7072 13.3178 14.3652 12.6598 14.693 11.8286L15.1995 10.5445Z"/></svg>'

// ---- Home -------------------------------------------------------------------

const HOME: RibbonTab = {
  id: 'Home',
  label: 'appTabHome',
  groups: () => [
    {
      label: 'appGroupAiAssistant',
      ai: true,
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
          run: 'aiCheckPrompt',
        },
        {
          kind: 'ai-button',
          label: 'aiAnalyzeBtn',
          tip: 'aiAnalyzeBtn',
          icon: AI_ANALYZE_ICON,
          run: 'aiAnalyzePrompt',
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
            { tip: 'appFormatPainterTip', active: (c) => c.s.formatPainterActive, pressed: true },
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
              named: false,
              active: (c) => c.s.selectionFormat?.bold === true,
            }),
            tool('appItalic', '', 'italic', {
              markup: '<em>I</em>',
              named: false,
              active: (c) => c.s.selectionFormat?.italic === true,
            }),
            tool('appUnderline', '', 'underline', {
              markup: '<u>U</u>',
              named: false,
              active: (c) => c.s.selectionFormat?.underline === true,
            }),
            tool('appDoubleUnderline', '', 'underline:double', {
              markup: '<u style="text-decoration-style: double">D</u>',
              named: false,
            }),
            tool('appStrikethrough', '', 'strike', {
              markup: '<s>S</s>',
              named: false,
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
            { button: true, pick: (value) => `format-as-table:${value}` },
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
            { button: true, pick: (value) => `cell-style:${value}` },
          ),
        ]),
      ],
    },
    {
      label: 'appGroupCells',
      items: [
        box('ribbon-rows', [
          {
            ...row(
              (c) => `${c.t('appFormatCells')} ${platformShortcuts('⌘1')}`,
              '🎨',
              'appFormatCells',
              'format-cells',
            ),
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
              tip: (c) => `${c.t('appGoTo')} ${platformShortcuts('⌘G')}`,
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

const INSERT: RibbonTab = {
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
      items: [large('appNewComment', 'appAtSelection', '🗨', 'note-open')],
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
      value: current,
      text: (c) => fitOptions(c).find((option) => option.value === current(c))?.label ?? current(c),
    },
  )
}

const PAGE_LAYOUT: RibbonTab = {
  id: 'Page Layout',
  label: 'appTabPageLayout',
  groups: () => [
    {
      label: 'appGroupThemes',
      items: [
        largeMenu('appGroupThemes', '🎨', 'appThemesTitle', () =>
          THEME_PRESETS.map((preset) => ({
            value: `page-layout:theme:${preset.id}`,
            label: preset.name,
          })),
        ),
        box('row-stack', [
          rowMenu('appColors', '▤', 'appThemeColorsTitle', () =>
            COLOR_SCHEMES.map((scheme) => ({
              value: `page-layout:theme-colors:${scheme.id}`,
              label: scheme.name,
            })),
          ),
          rowMenu('appFonts', 'A', 'appThemeFontsTitle', () =>
            FONT_SCHEMES.map((scheme) => ({
              value: `page-layout:theme-fonts:${scheme.id}`,
              label: scheme.name,
            })),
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
              value: c.s.pageLayout.margins
                ? c.t(
                    c.s.pageLayout.margins === 'normal'
                      ? 'appMarginNormal'
                      : c.s.pageLayout.margins === 'wide'
                        ? 'appMarginWide'
                        : 'appMarginNarrow',
                  )
                : c.t('appAsSavedInFile'),
            }),
          (c) =>
            options(c, [
              ['page-layout:margins:normal', 'appMarginNormal'],
              ['page-layout:margins:wide', 'appMarginWide'],
              ['page-layout:margins:narrow', 'appMarginNarrow'],
            ]),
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
        largeMenu('appSizeLabel', '▭', 'appPaperSizeTitle', () => [
          { value: 'page-layout:paper:1', label: 'Letter' },
          { value: 'page-layout:paper:5', label: 'Legal' },
          { value: 'page-layout:paper:3', label: 'Tabloid' },
          { value: 'page-layout:paper:7', label: 'Executive' },
          { value: 'page-layout:paper:8', label: 'A3' },
          { value: 'page-layout:paper:9', label: 'A4' },
          { value: 'page-layout:paper:11', label: 'A5' },
        ]),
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
              label: 'appViewCheck',
              tip: 'appGridlines',
              checked: (c) => c.s.pageLayout.showGridlines,
              command: 'toggle-gridlines',
            },
            {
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
              label: 'appViewCheck',
              tip: 'appHeadings',
              checked: (c) => c.s.pageLayout.showHeadings,
              command: 'toggle-headings',
            },
            {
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

// ---- Formulas -----------------------------------------------------------------

/** Formulas > Use in Formula: filled when the menu opens, from the live workbook. */
export const USE_IN_FORMULA = 'use-in-formula'

const FORMULAS: RibbonTab = {
  id: 'Formulas',
  label: 'appTabFormulas',
  groups: () => [
    {
      label: 'appGroupFunctionLibrary',
      items: [
        large('appInsertFunction', 'appBrowseCatalog', 'ƒx', 'insert-function-open'),
        largeMenu('appAutoSum', 'Σ', 'appAutoSumTitle', autoSumOptions, {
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
          { ...row('appDefineName', '🏷', 'appDefineName', 'name-manager-open'), caret: true },
          rowMenu('appUseInFormula', 'ƒ', 'appUseInFormulaTitle', () => [
            { value: USE_IN_FORMULA, label: '' },
          ]),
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

const DATA: RibbonTab = {
  id: 'Data',
  label: 'appTabData',
  groups: () => [
    {
      label: 'appPivotTable',
      items: [
        large('appPivotTable', 'appOoxmlPivot', '⊞', 'pivot-open'),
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
          row('appMergeWorkbooks', '⧉', 'appMergeWorkbooksTip', 'merge-workbooks'),
          row('appRefreshAll', '⟳', 'appRefreshAllTitle', 'refresh-all'),
        ]),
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

const REVIEW: RibbonTab = {
  id: 'Review',
  label: 'appTabReview',
  groups: () => [
    {
      label: 'appGroupProofing',
      items: [
        large('appWorkbookStatsLabel', 'appSheetsCellsFormulas', '🧮', 'workbook-statistics'),
      ],
    },
    {
      label: 'appGroupLanguage',
      items: [
        largeMenu(
          'appTranslate',
          '文',
          'appTranslateTitle',
          () => TRANSLATE_LANGUAGES.map((language) => ({ value: language, label: language })),
          { ai: true, pick: (language) => `ai-run:${language}` },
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
      items: [large('appGroupNotes', 'appNotesDetail', '🗨', 'note-open', { caret: true })],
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

const VIEW: RibbonTab = {
  id: 'View',
  label: 'appTabView',
  groups: () => [
    {
      label: 'appGroupWorkbookViews',
      items: [
        large('appNormalView', 'appCurrentViewTitle', '▦', normalView, {
          active: (c) => c.s.pageLayout.pageBreakPreview !== true,
        }),
        large('appPageBreakPreview', 'appPageBreakPreviewTitle', '┆', pageBreakView, {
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
        largeMenu('appZoomLabel', '🔍', 'appZoomSheetTitle', () =>
          [50, 75, 100, 125, 150, 200].map((percent) => ({
            value: `zoom:${percent}`,
            label: `${percent}%`,
          })),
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

// ---- Chart Design (contextual) --------------------------------------------------

const CHART_TYPES: readonly (readonly [string, ChromeKey])[] = [
  ['column', 'appChartColumn'],
  ['bar', 'appChartBar'],
  ['line', 'appChartLine'],
  ['area', 'appChartTypeArea'],
  ['pie', 'appChartPie'],
  ['doughnut', 'appChartDoughnut'],
]

const canEditChart = (c: RibbonContext): boolean => c.s.selectedChart?.canEdit === true

const CHART_DESIGN: RibbonTab = {
  id: 'Chart Design',
  label: 'appTabChartDesign',
  contextual: (s) => s.selectedChart !== null,
  groups: () => [
    {
      label: 'appGroupChartLayouts',
      items: [
        largeMenu('appAddChartElement', '📊', 'appAddChartElementTitle', chartElementOptions, {
          disabled: (c) => !canEditChart(c),
          disabledDetail: 'appSelectEditableChart',
        }),
        largeMenu(
          'appQuickLayout',
          '▦',
          'appQuickLayoutTitle',
          (c) => {
            const labels = c.t(
              c.s.selectedChart?.isPie ? 'appLayoutLabelsNamePct' : 'appLayoutLabelsValue',
            )
            return [
              { value: 'chart-layout:1', label: c.t('appLayout1', { labels }) },
              { value: 'chart-layout:2', label: c.t('appLayout2', { labels }) },
              { value: 'chart-layout:3', label: c.t('appLayout3') },
              { value: 'chart-layout:4', label: c.t('appLayout4', { labels }) },
            ]
          },
          { disabled: (c) => !canEditChart(c), disabledDetail: 'appSelectEditableChart' },
        ),
        largeMenu(
          'appChangeColors',
          '🎨',
          (c) => c.t(c.s.selectedChart?.isPie ? 'appRecolorSlices' : 'appRecolorSeries'),
          (c) =>
            options(c, [
              ['chart-colors:office', 'appColorsOffice'],
              ['chart-colors:blue', 'appColorsBlue'],
              ['chart-colors:green', 'appColorsGreen'],
              ['chart-colors:warm', 'appColorsWarm'],
              ['chart-colors:gray', 'appColorsGray'],
            ]),
          {
            disabled: (c) => {
              const chart = c.s.selectedChart
              const count = (chart?.isPie ? chart.categoryCount : chart?.seriesCount) ?? 0
              return !canEditChart(c) || count <= 0
            },
            disabledDetail: 'appSelectEditableChart',
          },
        ),
      ],
    },
    {
      label: 'appChangeChartType',
      items: [
        ...CHART_TYPES.map(([type, label]) =>
          large(
            label,
            (c) =>
              c.t(
                c.s.selectedChart?.currentType === type
                  ? 'appCurrentType'
                  : c.s.selectedChart?.convertible && canEditChart(c)
                    ? 'appChangeChartType'
                    : 'appScatterKeepType',
              ),
            type === 'line' || type === 'area' ? '🗠' : '📊',
            `chart-type-${type}`,
            {
              active: (c) => c.s.selectedChart?.currentType === type,
              disabled: (c) => !(c.s.selectedChart?.convertible && canEditChart(c)),
            },
          ),
        ),
        largeMenu(
          'appGroupingBtn',
          '▤',
          'appGroupingTitle',
          (c) => {
            const grouping = c.s.selectedChart?.grouping
            // 'standard' is how line/area spell side-by-side in OOXML.
            const active =
              grouping === 'stacked' || grouping === 'percentStacked' ? grouping : 'clustered'
            return [
              {
                value: 'chart-grouping:clustered',
                label: c.t('appGroupingClustered') + check(active === 'clustered'),
              },
              {
                value: 'chart-grouping:stacked',
                label: c.t('appGroupingStacked') + check(active === 'stacked'),
              },
              {
                value: 'chart-grouping:percentStacked',
                label: c.t('appGroupingPercent') + check(active === 'percentStacked'),
              },
            ]
          },
          {
            when: (c) =>
              canEditChart(c) &&
              ['column', 'bar', 'line', 'area'].includes(c.s.selectedChart?.currentType ?? ''),
          },
        ),
      ],
    },
    {
      label: 'appGroupData',
      items: [
        large('appSelectDataBtn', 'appSeriesNamesRanges', '📊', 'chart-select-data', {
          disabled: (c) => !canEditChart(c),
        }),
        large('appSwitchRowColumn', 'appSwitchRowColumnDetail', '⇄', 'chart-switch-row-col', {
          disabled: (c) => !canEditChart(c) || (c.s.selectedChart?.categoryCount ?? 0) === 0,
        }),
        large('appFormatPane', 'appFormatPaneDetail', '🎨', 'chart-format-pane', {
          disabled: (c) => !canEditChart(c),
        }),
      ],
    },
    {
      label: 'appGroupChartActions',
      items: [
        large(
          'appDeleteChart',
          (c) => c.s.selectedChart?.title || c.t('appRemoveFromSheet'),
          '🗑',
          'chart-delete',
        ),
      ],
    },
  ],
}

/** Add Chart Element: ✓ mirrors the chart's current state (file plus pending edits). */
function chartElementOptions(c: RibbonContext): MenuOption[] {
  const chart = c.s.selectedChart
  const labelValue = chart?.isPie ? 'percent' : 'value'
  const activeLabels = chart?.dataLabels ?? 'none'
  const activeLegend = chart?.legend ?? 'none'
  return [
    { value: 'chart-element-title', label: c.t('appChartElTitle') },
    ...(chart?.hasAxes
      ? [
          {
            value: 'chart-element-axis-cat',
            label: c.t('appChartElAxisCat') + check(Boolean(chart.axisTitles?.category)),
          },
          {
            value: 'chart-element-axis-val',
            label: c.t('appChartElAxisVal') + check(Boolean(chart.axisTitles?.value)),
          },
        ]
      : []),
    ...(chart?.canLabel
      ? [
          ...(chart.isPie
            ? [
                {
                  value: 'chart-labels:category-percent',
                  label:
                    c.t('appChartElLabelsNamePct') + check(activeLabels === 'category-percent'),
                },
              ]
            : []),
          {
            value: `chart-labels:${labelValue}`,
            label:
              c.t(chart.isPie ? 'appChartElLabelsPct' : 'appChartElLabelsValues') +
              check(activeLabels === labelValue),
          },
          {
            value: 'chart-labels:none',
            label: c.t('appChartElLabelsNone') + check(activeLabels === 'none'),
          },
        ]
      : []),
    ...(['right', 'top', 'bottom', 'left', 'none'] as const).map((place) => ({
      value: `chart-legend:${place}`,
      label:
        c.t(
          place === 'right'
            ? 'appChartElLegendRight'
            : place === 'top'
              ? 'appChartElLegendTop'
              : place === 'bottom'
                ? 'appChartElLegendBottom'
                : place === 'left'
                  ? 'appChartElLegendLeft'
                  : 'appChartElLegendNone',
        ) + check(activeLegend === place),
    })),
  ]
}

/** The ribbon: the fixed tabs in Excel's order, then the contextual Chart Design tab. */
export const RIBBON: readonly RibbonTab[] = [
  HOME,
  INSERT,
  PAGE_LAYOUT,
  FORMULAS,
  DATA,
  REVIEW,
  VIEW,
  CHART_DESIGN,
]

/** Every command string an entry can run with this context, menus included. */
export function registryCommands(c: RibbonContext): string[] {
  const out: string[] = []
  const add = (command: Command): void => {
    const value = typeof command === 'string' ? command : command(c)
    if (value) out.push(value)
  }
  const visit = (item: RibbonItem): void => {
    switch (item.kind) {
      case 'large':
      case 'row':
      case 'tool':
        add(item.command)
        break
      case 'large-menu':
      case 'row-menu':
      case 'select':
        for (const option of item.options(c)) {
          const value = item.pick ? item.pick(option.value, c) : option.value
          if (value && value !== USE_IN_FORMULA) out.push(value)
        }
        break
      case 'checks':
        for (const entry of item.items) add(entry.command)
        break
      case 'box':
        item.items.forEach(visit)
        break
      case 'widget':
      case 'ai-button':
        break
    }
  }
  for (const tab of RIBBON) for (const group of tab.groups(c)) group.items.forEach(visit)
  return out
}

// ---- The chrome's own commands ------------------------------------------------

const CHART_TEXT: Record<string, 'title' | 'axis-category' | 'axis-value'> = {
  'chart-element-title': 'title',
  'chart-element-axis-cat': 'axis-category',
  'chart-element-axis-val': 'axis-value',
}

const SIMPLE_DIALOGS: Record<string, ChromeDialog> = {
  'format-cells': { kind: 'format-cells' },
  'row-height-open': { kind: 'axis-size', axis: 'row' },
  'col-width-open': { kind: 'axis-size', axis: 'col' },
  'link-open': { kind: 'link' },
  'sort-custom-open': { kind: 'sort' },
  'remove-duplicates-open': { kind: 'remove-duplicates' },
  'name-manager-open': { kind: 'name-manager' },
  'pivot-open': { kind: 'pivot' },
  'insert-function-open': { kind: 'insert-function', category: 'All' },
  'goal-seek-open': { kind: 'goal-seek' },
  'subtotal-open': { kind: 'subtotal' },
  'consolidate-open': { kind: 'consolidate' },
  'goto-open': { kind: 'goto' },
  'zoom-open': { kind: 'zoom' },
  'header-footer-open': { kind: 'header-footer' },
  'allow-edit-ranges-open': { kind: 'allow-edit-ranges' },
}

/** The commands the chrome runs itself (dialogs, the AI panel, the formula bar fold). */
export const CHROME_COMMANDS: readonly string[] = [
  ...Object.keys(SIMPLE_DIALOGS),
  ...Object.keys(CHART_TEXT),
  'pivot-edit',
  'pivot-refresh',
  'formula-bar-toggle',
]

/** What the chrome needs to run its own commands. */
export interface ChromeCommandHost {
  readonly snapshot: ChromeSnapshot
  readonly actions: {
    pivotEditSeed(): PivotEditSeed | null
    refreshPivot(): string | null
    command(command: string): void
    runAi(prompt: string): void
  }
  readonly t: Translate
  openDialog(dialog: ChromeDialog): void
}

/**
 * Runs a command the chrome owns and returns true, or returns false for one the
 * controller's dispatcher (`ribbon-actions.ts`) handles.
 */
export function runChromeCommand(command: string, host: ChromeCommandHost): boolean {
  const simple = SIMPLE_DIALOGS[command]
  if (simple) {
    host.openDialog(simple)
    return true
  }
  if (command.startsWith('insert-function-open:')) {
    host.openDialog({
      kind: 'insert-function',
      category: command.slice('insert-function-open:'.length),
    })
    return true
  }
  const chartText = CHART_TEXT[command]
  if (chartText) {
    if (host.snapshot.selectedChart) host.openDialog({ kind: 'chart-text', target: chartText })
    return true
  }
  if (command === 'pivot-edit') {
    const seed = host.actions.pivotEditSeed()
    if (seed) host.openDialog({ kind: 'pivot-edit', seed })
    return true
  }
  if (command === 'pivot-refresh') {
    const error = host.actions.refreshPivot()
    if (error) host.actions.command(`error:${error}`)
    return true
  }
  if (command.startsWith('ai-run:')) {
    host.actions.runAi(host.t('appTranslatePrompt', { language: command.slice('ai-run:'.length) }))
    return true
  }
  if (command === 'formula-bar-toggle') {
    // Univer keeps the formula bar's expanded state in component state with no
    // command behind it; the fold arrow is the only way in.
    document
      .querySelector<HTMLElement>('[data-u-comp="formula-bar"] .univer-w-5.univer-cursor-pointer')
      ?.click()
    return true
  }
  return false
}
