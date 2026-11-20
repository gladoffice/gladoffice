// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The ribbon's item, group and tab types and the item builders (../commands.ts).
import type { Lang } from '@gladoffice/i18n'
import type { MenuOption } from '@gladoffice/ui/svelte/menu'
import type { ChromeKey, Translate } from '../i18n'
import type { ChromeSnapshot } from '../types'

/** What a registry entry may read to decide its label, state and command. */
export interface RibbonContext {
  readonly lang: Lang
  readonly s: ChromeSnapshot
  readonly t: Translate
  /// The ribbon's current font, fill and border colours (chrome-local, like Excel).
  readonly colors: { readonly font: string; readonly fill: string; readonly border: string }
  /// Defined names a formula on the active sheet can use, read when a menu opens.
  readonly formulaNames: () => readonly string[]
}

/** A label key, or a function of the context for labels that echo state. */
export type Label = ChromeKey | ((c: RibbonContext) => string)
/** The command a control runs; null runs nothing (e.g. Normal view while already normal). */
export type Command = string | ((c: RibbonContext, event?: MouseEvent) => string | null)

interface Common {
  /// Hidden from the registry's rendering when false (contextual controls).
  readonly when?: (c: RibbonContext) => boolean
  /// Marks an AI control: hidden until a provider is configured.
  readonly ai?: boolean
  /// The control's own command id (`controlId`) where its command repeats elsewhere in the
  /// ribbon or changes with the state (docs/spec/command-search.md).
  readonly id?: string
}

/** A menu's options are values (presets, names, sizes), not commands: search lists the menu. */
interface Values {
  readonly values?: boolean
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
export interface LargeMenu extends Common, Values {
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
export interface RowMenu extends Common, Values {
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
  /// A toggle's state, shown as aria-pressed (Bold, Wrap Text, the format painter).
  readonly active?: (c: RibbonContext) => boolean
  readonly tip?: Label
  readonly kbd?: string
  /// Name it for assistive tech (aria-label); off for tools whose text names them.
  readonly named?: boolean
}

/** Combobox-looking menu trigger. */
export interface SelectMenu extends Common, Values {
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

interface CheckItem {
  /// as `Common.id`, where the command repeats elsewhere in the ribbon
  readonly id?: string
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
  /// 'toggle' opens or closes the AI panel; otherwise the trusted dock preset it sends.
  readonly run: 'toggle' | 'sheets.check' | 'sheets.analyze'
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

interface RibbonGroup {
  readonly label: Label
  readonly items: readonly RibbonItem[]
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

/**
 * A control's command id, its `data-command` (docs/spec/command-search.md): `ribbon.<command>`
 * for a button (the coverage id tests select it by), `ribbon.menu:<label>` for a menu (whose
 * options are `<menu id>/<value>`), `ribbon.widget:<name>` and `ribbon.ai:<run>`; `id`
 * replaces the command or label part.
 */
export function controlId(
  item: Exclude<RibbonItem, Box | Checks> | CheckItem,
  c: RibbonContext,
): string | undefined {
  if (!('kind' in item)) return commandId(item.id ?? item.command, c)
  switch (item.kind) {
    case 'widget':
      return `ribbon.widget:${item.widget}`
    case 'ai-button':
      return `ribbon.ai:${item.run}`
    case 'large-menu':
    case 'row-menu':
    case 'select':
      return item.id || typeof item.label === 'string'
        ? `ribbon.menu:${item.id ?? item.label}`
        : undefined
    default:
      return commandId(item.id ?? item.command, c)
  }
}
function commandId(command: Command, c: RibbonContext): string | undefined {
  const value = typeof command === 'string' ? command : command(c)
  return value ? `ribbon.${value}` : undefined
}

export const check = (on: boolean): string => (on ? ' ✓' : '')
export const options = (
  c: RibbonContext,
  entries: readonly (readonly [value: string, label: ChromeKey])[],
): MenuOption[] => entries.map(([value, label]) => ({ value, label: c.t(label) }))

export const large = (
  label: Label,
  detail: Label,
  glyph: LargeButton['glyph'],
  command: Command,
  extra: Partial<LargeButton> = {},
): LargeButton => ({ kind: 'large', label, detail, glyph, command, ...extra })
export const largeMenu = (
  label: Label,
  glyph: string,
  tip: Label,
  menu: (c: RibbonContext) => MenuOption[],
  extra: Partial<LargeMenu> = {},
): LargeMenu => ({ kind: 'large-menu', label, glyph, tip, options: menu, ...extra })
export const row = (label: Label, glyph: string, tip: Label, command: Command): RowButton => ({
  kind: 'row',
  label,
  glyph,
  tip,
  command,
})
export const rowMenu = (
  label: Label,
  glyph: string,
  tip: Label,
  menu: (c: RibbonContext) => MenuOption[],
  extra: Partial<RowMenu> = {},
): RowMenu => ({ kind: 'row-menu', label, glyph, tip, options: menu, ...extra })
export const tool = (
  label: Label,
  glyph: string,
  command: Command,
  extra: Partial<ToolButton> = {},
) => ({ kind: 'tool', label, glyph, command, named: true, ...extra }) satisfies ToolButton
export const box = (className: string, items: readonly RibbonItem[]): Box => ({
  kind: 'box',
  className,
  items,
})
export const select = (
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
  ['appFnCatFinancial', '$', 'Financial'],
  ['appFnCatLogical', '?', 'Logical'],
  ['appFnCatText', 'A', 'Text'],
  ['appFnCatDateTime', '🕐', 'Date & Time'],
  ['appFnCatLookup', '🔍', 'Lookup'],
  ['appFnCatMathTrig', 'θ', 'Math'],
  ['appFnCatMore', '⋯', 'All'],
]

export const AI_CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 3.25C15.2802 3.25 18.75 6.71979 18.75 11C18.75 15.2802 15.2802 18.75 11 18.75C6.71979 18.75 3.25 15.2802 3.25 11C3.25 6.71979 6.71979 3.25 11 3.25Z"/><path d="M7.5 10.8235L9.64097 12.9645C9.93755 13.2611 10.4177 13.2634 10.7171 12.9697L14.7647 9"/><path d="M20 20.5L16.5 17"/></svg>'
export const AI_ANALYZE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.88589 14.2073H8.48682"/><path d="M3.88589 19.0112H8.48682"/><path d="M3.88589 9.40369H11.692"/><path d="M3.88589 4.59998H19.1645"/><path d="M15.1995 10.5445C15.3784 10.0908 16.0206 10.0908 16.1996 10.5445L16.706 11.8286C17.0338 12.6598 17.6918 13.3178 18.523 13.6456L19.8071 14.1521C20.2608 14.331 20.2608 14.9732 19.8071 15.1522L18.523 15.6586C17.6918 15.9864 17.0338 16.6444 16.706 17.4756L16.1996 18.7597C16.0206 19.2134 15.3784 19.2134 15.1995 18.7597L14.693 17.4756C14.3652 16.6444 13.7072 15.9864 12.876 15.6586L11.592 15.1522C11.1382 14.9732 11.1382 14.331 11.592 14.1521L12.876 13.6456C13.7072 13.3178 14.3652 12.6598 14.693 11.8286L15.1995 10.5445Z"/></svg>'
