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
  readonly aiAvailable: boolean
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
  /// Marks an AI control: hidden until a provider is configured; `partly`: it does something
  /// without one too, and its options leave out the rest.
  readonly ai?: boolean | 'partly'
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
  readonly disabled?: (c: RibbonContext) => boolean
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

export type RibbonItem =
  LargeButton | LargeMenu | RowButton | RowMenu | ToolButton | SelectMenu | Checks | Box | Widget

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
 * options are `<menu id>/<value>`) and `ribbon.widget:<name>`; `id` replaces the command or
 * label part.
 */
export function controlId(
  item: Exclude<RibbonItem, Box | Checks> | CheckItem,
  c: RibbonContext,
): string | undefined {
  if (!('kind' in item)) return commandId(item.id ?? item.command, c)
  switch (item.kind) {
    case 'widget':
      return `ribbon.widget:${item.widget}`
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
) => ({ kind: 'tool', label, glyph, command, ...extra }) satisfies ToolButton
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
