// SPDX-License-Identifier: Apache-2.0
// The quick bar's shortcut in Settings › Quick bar (docs/spec/desktop.md, The shortcut): the
// main process checks the same rules again (apps/desktop/electron/quickbar.ts, validShortcut).

/**
 * A pressed key combination as an Electron accelerator: Ctrl, Alt or (on macOS) ⌘, Shift
 * optional, with a letter, a digit, Space or F1–F12; anything else none.
 */
export function acceleratorOf(
  event: Pick<KeyboardEvent, 'code' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>,
  mac: boolean,
): string | undefined {
  const key =
    /^Key([A-Z])$/.exec(event.code)?.[1] ??
    /^Digit(\d)$/.exec(event.code)?.[1] ??
    (event.code === 'Space' || /^F(?:[1-9]|1[0-2])$/.test(event.code) ? event.code : undefined)
  // the Windows key is the system's own
  if (!key || (event.metaKey && !mac)) return undefined
  const modifiers = [
    event.ctrlKey && 'Control',
    event.altKey && 'Alt',
    event.shiftKey && 'Shift',
    event.metaKey && 'Command',
  ].filter((modifier): modifier is string => !!modifier)
  if (!modifiers.some((modifier) => modifier !== 'Shift')) return undefined
  return [...modifiers, key].join('+')
}

const MAC_SIGNS: Record<string, string> = {
  Control: '⌃',
  Alt: '⌥',
  Shift: '⇧',
  Command: '⌘',
  Space: '␣',
}

/** an accelerator in Mac notation, for `platformShortcuts` to show in the system's form */
export const macNotation = (accelerator: string): string =>
  accelerator
    .split('+')
    .map((part) => MAC_SIGNS[part] ?? part)
    .join('')
