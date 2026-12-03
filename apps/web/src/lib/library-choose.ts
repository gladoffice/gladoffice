// SPDX-License-Identifier: Apache-2.0
/**
 * What choosing a library item does (docs/spec/libraries.md, 3): Insert into a tab (a
 * template only into its own editor's), or New file: a new tab, or the empty tab of the
 * item's own editor the library was opened from. It never asks. Loaded with a library, never
 * in the shell's first load.
 */
import type { LibraryInsertItem } from '@gladoffice/platform'
import { tileKind } from '../file-kind'
import type { LibraryOrigin } from '../libraries'
import { deliverInsert } from './libraries.svelte'
import { activate, findTab, type Tab } from './workspace/state.svelte'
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
   * that makes its tab, as from Home (the tab is shown).
   */
  load(): Promise<() => Tab | undefined>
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
  /** hand the item to the tab's editor (`library-insert`) */
  insert(tab: Tab, item: LibraryInsertItem): void
  /** `next` takes `old`'s place in the strip; `old` closes without asking about its changes */
  replace(old: Tab, next: Tab): Promise<void>
  activate(id: string): void
}

type ChooseOutcome = 'inserted' | 'new' | 'applied'

const workspaceHost: ChooseHost = {
  findTab,
  // an editor waiting for the item as a promise (pickSvgAsset) takes it there
  insert: (tab, item) =>
    void (deliverInsert(tab.id, item) || tab.send({ type: 'library-insert', item })),
  replace: replaceTab,
  // the library closed back to the tab's address
  activate: (id) => activate(id, false),
}

/**
 * Choose `choice` in a library whose mode is `origin`. `close` closes the library: back to
 * the tab an item was inserted into (its id), else its history entry giving way to the new
 * tab's.
 */
export async function chooseLibraryItem(
  choice: LibraryChoice,
  origin: LibraryOrigin,
  close: (insertedInto?: string) => void,
  host: ChooseHost = workspaceHost,
): Promise<ChooseOutcome> {
  const ownEditor = (tab: Tab) => tileKind(tab.kind, tab.docKind) === choice.editor
  const target = origin.insert ? host.findTab(origin.insert) : undefined
  if (target && choice.insert && (!choice.ownEditorOnly || ownEditor(target))) {
    const item = await choice.insert()
    host.insert(target, item)
    close(target.id)
    host.activate(target.id)
    return 'inserted'
  }
  // New file: an empty tab of the item's own editor it was opened from is reused (3)
  const from = origin.new ? host.findTab(origin.new) : undefined
  const blank = from && ownEditor(from) && from.untouched ? from : undefined
  const make = await choice.load()
  close()
  const tab = make()
  if (!blank || !tab || tab === blank) return 'new'
  await host.replace(blank, tab)
  return 'applied'
}
