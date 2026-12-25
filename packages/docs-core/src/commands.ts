// SPDX-License-Identifier: Apache-2.0
import { isComposing } from '@gladoffice/ui/composing'
import { letterKey } from '@gladoffice/ui/letter-key'
import { t, type StringKey } from './i18n/locale'

export interface DocsShortcut {
  code: string
  modifier?: 'mod' | 'control'
  alt?: boolean
  shift?: boolean
}

export interface DocsCommand {
  id: string
  labelKey: StringKey
  shortcuts?: readonly DocsShortcut[]
  /** Document commands also work while a dialog or search field has focus. */
  scope?: 'editor' | 'document'
  enabled?: () => boolean
  checked?: () => boolean
  run(): void | boolean | Promise<void | boolean>
}

const SIGNS: Record<string, string> = {
  '+': 'Equal',
  '=': 'Equal',
  '-': 'Minus',
  '/': 'Slash',
  '[': 'BracketLeft',
  ']': 'BracketRight',
}
/** a comma or full stop on a letter's place (Dvorak's W and E), with Shift too */
const POINTS: Record<string, string> = { ',': 'Comma', '<': 'Comma', '.': 'Period', '>': 'Period' }

/**
 * The US key a shortcut means (docs/spec/quality.md, Shortcut letters): of the letter or the
 * sign the layout types, else the place of the key; empty for no shortcut key.
 */
export function shortcutCode(event: KeyboardEvent): string {
  const letter = letterKey(event)
  if (/^[a-z]$/.test(letter)) return `Key${letter.toUpperCase()}`
  const place = event.code ?? ''
  // the digits Docs has shortcuts for stay digits: Czech types + on the 1
  if (/^Digit[0-35]$/.test(place)) return place
  // a letter's place that types a sign, such as Colemak's semicolon on P, is not that letter
  if (letter === 'process') return ''
  return SIGNS[letter] ?? (place.startsWith('Key') ? (POINTS[letter] ?? '') : place)
}

function matches(event: KeyboardEvent, shortcut: DocsShortcut): boolean {
  const modifier =
    shortcut.modifier === 'mod'
      ? event.metaKey || event.ctrlKey
      : shortcut.modifier === 'control'
        ? event.ctrlKey && !event.metaKey
        : !event.metaKey && !event.ctrlKey
  return (
    modifier &&
    shortcutCode(event) === shortcut.code &&
    event.altKey === !!shortcut.alt &&
    // German, Spanish and French type the slash itself with Shift
    (event.shiftKey === !!shortcut.shift || event.key === '/')
  )
}

/** Shared dispatch and live state for ribbon buttons, menus, shortcuts and palettes. */
export function createCommandRegistry(definitions: readonly DocsCommand[]) {
  const commands = new Map<string, DocsCommand>()
  for (const command of definitions) {
    if (commands.has(command.id)) throw new Error(`Duplicate Docs command: ${command.id}`)
    commands.set(command.id, command)
  }
  const get = (id: string): DocsCommand => {
    const command = commands.get(id)
    if (!command) throw new Error(`Unknown Docs command: ${id}`)
    return command
  }
  const state = (id: string) => {
    const command = get(id)
    return {
      id,
      labelKey: command.labelKey,
      label: t(command.labelKey),
      enabled: command.enabled?.() ?? true,
      checked: command.checked?.(),
      shortcuts: command.shortcuts ?? [],
    }
  }
  const execute = async (id: string): Promise<boolean> => {
    const command = get(id)
    if (command.enabled?.() === false) return false
    return (await command.run()) !== false
  }
  return {
    state,
    list: () => [...commands.keys()].map(state),
    execute,
    async dispatchShortcut(event: KeyboardEvent, context: { inEditor: boolean }): Promise<boolean> {
      if (event.defaultPrevented || isComposing(event)) return false
      for (const command of commands.values()) {
        if (command.scope !== 'document' && !context.inEditor) continue
        if (!command.shortcuts?.some((shortcut) => matches(event, shortcut))) continue
        // Claim the key before an asynchronous command yields to shell listeners.
        // A disabled editor command must not fall through to a browser action.
        event.preventDefault()
        return execute(command.id)
      }
      return false
    },
  }
}

export type DocsCommandRegistry = ReturnType<typeof createCommandRegistry>
