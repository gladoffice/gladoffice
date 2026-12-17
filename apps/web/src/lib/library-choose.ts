// SPDX-License-Identifier: Apache-2.0
/**
 * What choosing a library item does (docs/spec/libraries.md, 3): Insert into a tab (a
 * template only into its own editor's), or New file: a new tab, or the empty tab of the
 * item's own editor the library was opened from. It never asks. Loaded with a library, never
 * in the shell's first load.
 */
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { tileKind } from '../file-kind'
import type { LibraryOrigin } from '../libraries'
import { t } from '../i18n/runtime.svelte'
import { historyStep } from './history-queue'
import { openLibraryItem } from './library-fallback'
import { notify } from './notices.svelte'
import { activate, findTab, workspace, type Tab } from './workspace/state.svelte'
import { replaceTab } from './workspace/tabs'

/** A chosen item, as each library describes it. */
export interface LibraryChoice {
  /**
   * the item's editor, as a tab's Home card names it (`tileKind`): a template's is the editor
   * it opens in (`templateEditor`), a picture's `image`, an asset's `svg`, a sound's `audio`,
   * a piece's `music`
   */
  editor: string
  /** the item's name in the interface language */
  name: string
  /**
   * Fetch what the new document needs (while the library still shows), then give the step
   * that makes its tab, as from Home (the tab is shown in a history entry of its own; with
   * `show` false it is made unshown, to take an empty tab's place and entry)
   */
  load(): Promise<(show?: boolean) => Tab | undefined>
  /** the item for insert mode (pictures, SVG assets, sounds, templates) */
  insert?(): Promise<LibraryInsertItem>
  /**
   * insert mode hands the item only to a tab of its own editor (a template, which that
   * editor asks how to use; libraries.md, 5); another tab gets it as a new document
   */
  ownEditorOnly?: boolean
}

/** The workspace's side of the rule (tests give their own). */
export interface ChooseHost {
  findTab(id: string): Tab | undefined
  /** the tab can take an item now: its editor is up and it is not read-only (3) */
  receives(tab: Tab): boolean
  /** hand the item to the tab's editor (`library-insert`) */
  insert(tab: Tab, item: LibraryInsertItem): void
  /**
   * `next` takes `old`'s place in the strip while `old` is still blank (false, and both stay,
   * once it was edited or closed): it never discards an edit
   */
  replace(old: Tab, next: Tab): Promise<boolean>
  /** show the tab without a history entry of its own (the library closed back to it) */
  activate(id: string): void
  /** show the tab in a history entry of its own */
  show(id: string): void
  /**
   * `id`, which replaced the empty tab `replaced`: the current history entry becomes its
   * address when `replaced` was still the one shown (the active tab, no overlay such as
   * Settings or a gallery on top), checked once every pending traversal has landed; else it is
   * shown in an entry of its own and the current entry is left alone
   */
  takeEntry(id: string, replaced: string): void
  /** say that the target could not take the item, which opens as a new file instead */
  refused(): void
  /** open an item already loaded as a new file (after the library closed) */
  openItem(item: LibraryInsertItem): void
}

/** `void`: the choice's ticket was no longer valid, so it did nothing */
type ChooseOutcome = 'inserted' | 'new' | 'applied' | 'void'

const workspaceHost: ChooseHost = {
  findTab,
  receives: (tab) => tab.mounted && !tab.openElsewhere && !tab.readOnly,
  // kept until the editor answers, so a tab closed meanwhile still opens it apart
  insert(tab, item) {
    const id = crypto.randomUUID()
    tab.libraryPending.set(id, item)
    tab.send({ type: 'library-insert', item, id })
  },
  replace: replaceTab,
  // the library closed back to the tab's address
  activate: (id) => activate(id, false),
  show: (id) => activate(id),
  takeEntry(id, replaced) {
    void historyStep(() => {
      // replaceTab shows the new tab only when the replaced one was the active tab; its
      // address still current means nothing (Settings, a gallery) is on top of it
      if (workspace.active === id && location.hash === `#/${replaced}`)
        history.replaceState(null, '', `#/${id}`)
      else activate(id)
    })
  },
  refused: () => notify(() => t('libraryInsertUnavailable')),
  // the library closing now: the item's tab is shown
  openItem: (item) => openLibraryItem(item, true),
}

/**
 * A chosen picture as insert mode hands it on: its title in the interface language as
 * `name` (the Image editor's layer name), for the background with `into`, a pixel-art pick
 * with `pixelated: true` (libraries.md, 5)
 */
export const pictureInsert = (
  file: OfficeFile,
  pick: { pixelated?: boolean; title?: string },
  into?: 'background',
): LibraryInsertItem => ({
  library: 'pictures',
  file,
  ...(pick.title ? { name: pick.title } : {}),
  ...(into ? { into } : {}),
  ...(pick.pixelated ? { pixelated: true as const } : {}),
})

/**
 * Choose `choice` in a library whose mode is `origin`. `close` closes the library: back to
 * the tab an item was inserted into (its id), else its history entry giving way to the new
 * tab's. `ticket` is the choice's ticket (libraries.md, 3): every side effect — handing the
 * item over, closing the library, making, showing or replacing a tab, the address — checks
 * it synchronously first, and a choice whose library the user left (or opened again) does
 * nothing at all.
 */
export async function chooseLibraryItem(
  choice: LibraryChoice,
  origin: LibraryOrigin,
  /** closes the library onto that tab's entry when given (done when it resolves) */
  close: (onto?: string) => void | Promise<void>,
  host: ChooseHost = workspaceHost,
  ticket: () => boolean = () => true,
): Promise<ChooseOutcome> {
  const ownEditor = (tab: Tab) => tileKind(tab.kind, tab.docKind) === choice.editor
  const named = origin.insert ? host.findTab(origin.insert) : undefined
  // a target that cannot take it now (locked, not mounted) gets nothing: a new file, said so
  if (named && !host.receives(named)) host.refused()
  const target = named && host.receives(named) ? named : undefined
  if (target && choice.insert && (!choice.ownEditorOnly || ownEditor(target))) {
    const item = await choice.insert()
    if (!ticket()) return 'void'
    // checked again at delivery: the tab may have been closed or locked while it loaded
    if (host.findTab(target.id) === target && !target.closed && host.receives(target)) {
      host.insert(target, item)
      void close(target.id)
      host.activate(target.id)
      return 'inserted'
    }
    host.refused()
    // the item already loaded opens as a new file, never fetched a second time, once the
    // library has closed (its entry gives way first, so Back never reopens it); a template
    // is made as New file below
    if (item.library !== 'templates') {
      void close()
      host.openItem(item)
      return 'new'
    }
  }
  // New file: an empty tab of the item's own editor it was opened from is reused (3)
  const from = origin.new ? host.findTab(origin.new) : undefined
  const blank = from && ownEditor(from) && from.untouched ? from : undefined
  const make = await choice.load()
  if (!ticket()) return 'void'
  // decided now, not when chosen: the tab may have been edited meanwhile
  const reuse = blank && blank.untouched && !blank.dirty && !blank.closed
  if (!reuse) {
    void close()
    make()
    return 'new'
  }
  // the item takes the empty tab's place and its history entry (as Open image does): the
  // library closes back onto that entry, the item's tab is made unshown and takes it over
  await close(blank.id)
  if (!ticket()) return 'void'
  // back on its entry, the empty tab is in front, also when no hashchange followed the address
  // (a gallery opened by its address, no Back): the template gallery shows over Home, which
  // would leave the new tab unshown and give it an entry of its own over the closed tab's
  host.activate(blank.id)
  const tab = make(false)
  if (!tab || tab === blank) return 'new'
  const replaced = await host.replace(blank, tab)
  // a library opened (or left) while the tab was replaced: its address is left alone
  if (!ticket()) return 'void'
  if (replaced) {
    host.takeEntry(tab.id, blank.id)
    return 'applied'
  }
  // edited at the last moment: the item opens beside it, in an entry of its own
  host.show(tab.id)
  return 'new'
}
