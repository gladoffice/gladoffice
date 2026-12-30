// SPDX-License-Identifier: Apache-2.0
// A menu's Paste reads the clipboard (docs/spec/desktop-electron.md, Permissions): the preload
// tells the main process of the person's click, or Run in command search, which lets one read
// through.

const PASTE_SPECIAL = ['value', 'formula', 'format', 'col-width', 'besides-border']
/** the `data-command` of every menu item and button that pastes */
const PASTE_ITEMS = new Set([
  'canvas.paste',
  'canvas.pasteText',
  'svg.edit.paste',
  'image.edit.paste',
  'image.edit.paste-in-place',
  'home.paste',
  'home.paste-source',
  'home.paste-merge',
  'home.paste-text',
  'home.paste-special',
  'context.paste',
  'context.pasteText',
  'ribbon.paste',
  // Sheets: the ribbon's Paste Special and the grid's right-click menu
  ...PASTE_SPECIAL.map((kind) => `ribbon.menu:appPasteSpecial/paste-special:${kind}`),
  'univer.command.paste',
  ...PASTE_SPECIAL.map((kind) => `sheet.command.paste-${kind}`),
  'music.barMenu.pasteAsNewBars',
  'dialog.chart-data.Paste data',
])

type Choice = Pick<Event, 'isTrusted' | 'target' | 'type'> &
  Partial<Pick<KeyboardEvent, 'key' | 'shiftKey'>>

/**
 * The command the person chose: Run on a row of command search (its button, or Shift+Enter in
 * the field), whose own click on the command's control is a script's, or a click on a control.
 */
function chosenCommand({ target, type, key, shiftKey }: Choice): string | null | undefined {
  const at = target as Partial<Element> | null
  const run =
    type === 'click'
      ? at?.closest?.('.gladoffice-command-search-run')
      : key === 'Enter' && shiftKey
        ? at
            ?.closest?.('.gladoffice-command-search')
            ?.querySelector('.is-active .gladoffice-command-search-run')
        : null
  if (run) return run.closest('[data-search-id]')?.getAttribute('data-search-id')
  return type === 'click' ? at?.closest?.('[data-command]')?.getAttribute('data-command') : null
}

/** Whether the person's own click or key (a script's is not trusted) chose a menu's Paste. */
export function isPasteChoice(event: Choice): boolean {
  return event.isTrusted && PASTE_ITEMS.has(chosenCommand(event) ?? '')
}

/** how long after the click the page may ask: an editor may first load its paste code */
const READ_MS = 3_000

export class MenuPaste {
  private clicked = -Infinity

  click(now: number): void {
    this.clicked = now
  }

  /** one read for a click, asked by the app's own page in the focused window */
  mayRead(from: { app: boolean; focused: boolean }, now: number): boolean {
    if (!from.app || !from.focused || now - this.clicked > READ_MS) return false
    this.pageLoading()
    return true
  }

  pageLoading(): void {
    this.clicked = -Infinity
  }
}
