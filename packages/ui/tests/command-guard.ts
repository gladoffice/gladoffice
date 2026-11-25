// SPDX-License-Identifier: Apache-2.0
// The guard behind "every visible button has a command id" (docs/spec/command-search.md,
// Acceptance), a test helper every editor's command search test imports by path: no package
// export (architecture.md, Dependency rules).
import { labelOf, nameOf } from '../src/command-search/dom'
import { isShown } from '../src/command-search/reveal'

/** A control the guard leaves alone: what `selector` matches is no command, for this `reason`. */
export interface GuardException {
  selector: string
  reason: string
}

/**
 * What is no command anywhere: the search's own popover, the File menu's and menu bars' openers,
 * and a tab (a place the search switches to, as a ribbon tab; a tab that is a command too, a
 * side panel's, carries its own `data-command`).
 */
const NOT_COMMANDS =
  '.gladoffice-command-search, .gladoffice-file-menu-trigger, .gladoffice-menubar-button, [role="tab"], [data-picker]'

/**
 * The guard behind "every visible button has a command id" (docs/spec/command-search.md,
 * Acceptance), which every editor's tests run: the shown buttons and menu items in `root` that
 * have a name but no `data-command` (and no commanded control around them), as short markup, so
 * a control added without an id fails. `allow` lists the deliberate exceptions, each with the
 * reason it is no command (a row of a list, a value picker, a control the editor lists another way).
 */
export function commandlessControls(
  root: Element,
  allow: readonly GuardException[] = [],
): string[] {
  for (const exception of allow)
    if (!exception.reason.trim()) throw new Error(`no reason for ${exception.selector}`)
  const exempt = [NOT_COMMANDS, ...allow.map((exception) => exception.selector)].join(', ')
  return [...root.querySelectorAll<HTMLElement>('button, [role="button"], [role^="menuitem"]')]
    .filter(
      (control) =>
        !control.closest('[data-command]') &&
        !control.closest(exempt) &&
        isShown(control) &&
        (nameOf(control) || labelOf(control)),
    )
    .map((control) => control.outerHTML.slice(0, 140))
}
