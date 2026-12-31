// SPDX-License-Identifier: Apache-2.0
// Command search's entry (docs/spec/command-search.md): the quick-access button imports this
// module on first use, so the popover, the matcher, the index, the strings and the aliases
// are in no first open.
import { mount, unmount } from 'svelte'
import { format, isLang } from '@gladoffice/i18n'
import { isComposing } from '../composing'
import { installPopoverDismiss } from '../popover-dismiss'
import { dropdownOf } from '../menu-position'
import { scrollIntoViewGently } from '../scroll-into-view'
import { spotlight } from '../spotlight'
import { stylesOnce } from '../styles-once'
import css from './command-search.css?inline'
import CommandSearch from './CommandSearch.svelte'
import { aliasesFor } from './aliases'
import { buildIndex, type IndexEntry } from './build'
import { revealFileMenuRow, shownRow, sharedCommands } from './file-menu'
import { recentFor, remember } from './recent'
import { commandSelector, frame } from './reveal'
import { searchStrings, type SearchStrings } from './strings'
import type { CommandSearchProvider, CommandSearchSource, SearchCommand } from './types'

export interface OpenOptions {
  /** the quick-access Search commands button */
  button: HTMLButtonElement
  provider: CommandSearchProvider
  lang: string
  /** told when the popover opens and closes (the button's `aria-expanded`) */
  onchange?: (open: boolean) => void
  /**
   * stops holding what is typed while the search loads (`holdTyping`) and gives it, asked once
   * the field has the focus; the caller asks it too once this settles, in case it never does
   */
  typed?: () => string
}

/** The open search: one at a time in a document. */
let current: {
  close: (restore: boolean) => void
  field: HTMLInputElement
  button: HTMLButtonElement
} | null = null

/** The button's name in `lang` ("Search commands"), fetched with the dictionary. */
export async function searchName(lang: string): Promise<string> {
  return (await searchStrings.stringsFor(lang)).search
}

/** Opens the search below `button`; when it is open already, its field takes the focus. */
export async function openCommandSearch(options: OpenOptions): Promise<void> {
  // one whose editor went away (its tab closed) is let go
  if (current && !current.field.isConnected) current.close(false)
  if (current) {
    current.field.focus()
    take(current.field, options.typed)
    return
  }
  const { button, provider, lang, onchange } = options
  const group = button.parentElement!
  // where the person was working: a command that runs acts there (a text selection, a shape)
  const previous = button.ownerDocument.activeElement as HTMLElement | null
  stylesOnce(button, 'data-gladoffice-command-search', css)
  const strings = await searchStrings.stringsFor(lang)
  // closed meanwhile (another search opened, or the editor went away)
  if (current || !group.isConnected) return
  // the popover opens at once and takes what is typed; the index follows (an editor may draw
  // a ribbon tab off screen to read it)
  const ready = (async () => {
    const source = await provider()
    return { ...(await loadIndex(source, group, strings, lang)), recent: recentFor(source.editor) }
  })()

  const host = button.ownerDocument.createElement('div')
  host.className = 'gladoffice-command-search-host'
  group.append(host)
  const component = mount(CommandSearch, {
    target: host,
    props: {
      anchor: button,
      index: ready,
      strings,
      lang,
      onact: (command: SearchCommand) => act(command, show),
      onrun: (command: SearchCommand) => act(command, run),
    },
  })
  const panel = host.firstElementChild as HTMLElement
  const field = panel.querySelector('input')!
  const stopDismiss = installPopoverDismiss(() => close(false), {
    inside: () => [panel, button],
  })
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || isComposing(event)) return
    event.preventDefault()
    event.stopPropagation()
    close(true)
  }
  panel.addEventListener('keydown', escape)

  function close(restore: boolean) {
    if (current?.close !== close) return
    current = null
    stopDismiss()
    panel.removeEventListener('keydown', escape)
    void unmount(component)
    host.remove()
    onchange?.(false)
    if (restore) button.focus()
  }
  current = { close, field, button }
  onchange?.(true)
  await frame()
  field.focus()
  take(field, options.typed)

  /** A row was chosen (its rows exist once the index is ready): show it or run it. */
  async function act(command: SearchCommand, then: (command: SearchCommand) => Promise<void>) {
    close(false)
    remember((await ready).source.editor, command.id)
    await then(command)
  }

  /** The command's control, opened where it lives (a menu, a ribbon tab, a More menu). */
  async function locate(command: SearchCommand) {
    return locateIn(await ready, group, command.id)
  }

  /**
   * Run (docs/spec/command-search.md, Run): the very control the search shows is activated, as
   * a click on it would, after the focus goes back to where the person was working; never a
   * second path to the command, so it is undone like any edit.
   */
  async function run(command: SearchCommand) {
    if (command.saveType) return runSaveType(command.saveType)
    const element = (await locate(command)) as HTMLElement | null | undefined
    if (!element) {
      note(button, strings.unavailable)
      return
    }
    if (previous?.isConnected && previous !== button.ownerDocument.body)
      previous.focus({ preventScroll: true })
    element.click()
  }

  /**
   * Run of a "Save as <type>" entry: File › Save As…'s click with the type (command-search.md,
   * Save as and export types): the same request the row sends, naming the type, so the shell
   * opens the same Save As dialog with that type selected. The File menu stays shut.
   */
  function runSaveType(format: string) {
    if (previous?.isConnected && previous !== button.ownerDocument.body)
      previous.focus({ preventScroll: true })
    ;(button.ownerDocument.defaultView ?? window).dispatchEvent(
      new CustomEvent('gladoffice-save-as-request', { detail: { format } }),
    )
  }

  async function show(command: SearchCommand) {
    if ((await showCommand(command, () => locate(command), button, strings, lang)) !== 'shown')
      button.focus()
  }
}

/** The field, which has the focus now, gets what was typed while the search loaded. */
function take(field: HTMLInputElement, typed: (() => string) | undefined) {
  const text = typed?.()
  if (!text) return
  field.value += text
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/** An editor's index: its own commands and the shared File menu and quick-access rows. */
export interface LoadedIndex {
  source: CommandSearchSource
  /** the ids of the shared rows, shown by the shared code */
  sharedIds: Set<string>
  entries: IndexEntry[]
}

/**
 * Reads the index (docs/spec/command-search.md, The index and the adapters): the adapter's live
 * commands, the File menu's and quick access's rows of `group` (none without a group: the
 * shell's own controls) and the editor's aliases.
 */
export async function loadIndex(
  source: CommandSearchSource,
  group: Element | null,
  strings: SearchStrings,
  lang: string,
): Promise<LoadedIndex> {
  const [own, aliases] = await Promise.all([source.commands(), aliasesFor(source.editor, lang)])
  const shared = group ? sharedCommands(group, strings, lang) : []
  return {
    source,
    sharedIds: new Set(shared.map((command) => command.id)),
    entries: buildIndex([...own, ...shared], aliases),
  }
}

/** The control of command `id`, opened where it lives. */
export function locateIn(
  index: LoadedIndex,
  group: Element | null,
  id: string,
): Promise<Element | null | undefined> | Element | null | undefined {
  return group && index.sharedIds.has(id) ? revealShared(group, id) : index.source.reveal(id)
}

/** What showing a command did: spotlit it, or said one of the notes. */
type ShowOutcome = 'shown' | 'shortcut' | 'context' | 'unavailable'

/**
 * Shows a command as acting on its row does (Acting on a result): the place of a shortcut-only
 * or context-only command is said in a note under `button`, any other is located and
 * spotlit, or "Not available here right now" is said. Never runs it.
 */
export async function showCommand(
  command: SearchCommand,
  locate: () => Promise<Element | null | undefined> | Element | null | undefined,
  button: HTMLElement | null,
  strings: SearchStrings,
  lang: string,
): Promise<ShowOutcome> {
  if (command.place === 'shortcut' || command.place === 'context') {
    if (button) note(button, placeNote(command, strings, lang))
    return command.place
  }
  const element = await locate()
  if (element) {
    await highlight(element)
    return 'shown'
  }
  if (button) note(button, strings.unavailable)
  return 'unavailable'
}

/** Closes the search `button` opened, if it is open (a second click on the button). */
export function closeCommandSearch(button: HTMLButtonElement): boolean {
  if (current?.button !== button) return false
  current.close(true)
  return true
}

/** The note of a shortcut-only ("Shortcut: X") or context-only command. */
export function placeNote(command: SearchCommand, strings: SearchStrings, lang: string): string {
  return command.place === 'shortcut'
    ? format(strings.shortcut, { key: command.shortcut ?? '' }, isLang(lang) ? lang : 'en')
    : strings.contextMenu
}

async function revealShared(group: Element, id: string): Promise<Element | null> {
  const quick = group.querySelector(`:scope > ${commandSelector(id)}`)
  // a "Save as <type>" entry is shown where File › Save As… is
  return quick ?? revealFileMenuRow(group, shownRow(id))
}

/**
 * Brings a revealed control into view, gives it the focus and spotlights it for about 2 s
 * (spotlight.ts; docs/spec/command-search.md, The spotlight). Waits a frame first, so a menu
 * that has just opened has placed itself and moved its own focus.
 */
export async function highlight(element: Element): Promise<void> {
  await frame()
  const target = element as HTMLElement
  // a panel or sheet that has just opened may still slide in or grow as its parts load
  await holdsStill(target)
  scrollIntoViewGently(target, NEAREST)
  target.focus?.({ preventScroll: true })
  // a field drawn by its label or button (a colour well) is spotlit there
  const shown = (target.matches('input') && target.closest<HTMLElement>('label, button')) || target
  spotlight(shown)
  void keepInView(target, shown)
}

const NEAREST = { block: 'nearest', inline: 'nearest' } as const

/**
 * Scrolls to the target again while it is spotlit: a slow page may drop the smooth scroll, or
 * lay the panel out anew after it. Does nothing to a target in view; a press, a key or the
 * wheel ends the spotlight, and this with it.
 */
async function keepInView(target: HTMLElement, shown: HTMLElement): Promise<void> {
  for (;;) {
    await holdsStill(target)
    if (!shown.hasAttribute('data-spotlight')) return
    target.scrollIntoView?.(NEAREST)
  }
}

/** Waits until the target's place is the same for three frames, at most about 0.6 s. */
async function holdsStill(target: HTMLElement): Promise<void> {
  let last = ''
  for (let still = 0, tries = 0; still < 3 && tries < 40; tries++) {
    const box = target.getBoundingClientRect()
    const now = `${box.left},${box.top},${box.width},${box.height}`
    still = now === last ? still + 1 : 0
    last = now
    await frame()
  }
}

let lastNote: HTMLElement | null = null

/** A short `role="status"` bubble under the button for about 3 s. */
function note(button: HTMLElement, text: string): void {
  lastNote?.remove()
  const bubble = button.ownerDocument.createElement('div')
  bubble.className = 'gladoffice-command-search-note'
  bubble.setAttribute('role', 'status')
  bubble.setAttribute('popover', 'manual')
  bubble.textContent = text
  button.parentElement!.append(bubble)
  bubble.showPopover?.()
  const stop = dropdownOf(button)(bubble)
  lastNote = bubble
  setTimeout(() => {
    stop()
    bubble.remove()
    if (lastNote === bubble) lastNote = null
  }, 3000)
}
