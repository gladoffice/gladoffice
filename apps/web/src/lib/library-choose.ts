// SPDX-License-Identifier: Apache-2.0
/**
 * What choosing a library item does (docs/spec/libraries.md, 3): in insert mode it goes into
 * its tab (a template only into its own editor's); from Home or another editor it opens as
 * a new document; from its own editor it takes the place of an empty document, or asks
 * first. Loaded with a library, never in the shell's first load.
 */
import type { LibraryInsertItem, OfficeFile } from '@gladoffice/platform'
import { tileKind } from '../file-kind'
import type { LibraryOrigin } from '../libraries'
import { askLibraryUse, type LibraryUseAnswer } from './dialogs.svelte'
import { deliverInsert } from './libraries.svelte'
import { activate, findTab, moveTab, workspace, type Tab } from './workspace/state.svelte'
import { closeTab } from './workspace/tabs'

/** A chosen item, as each library describes it. */
export interface LibraryChoice {
  /**
   * the item's editor, as a tab's Home card names it (`tileKind`): a template's is the editor
   * it opens in (`templateEditor`), a picture's `image`, an asset's `svg`, a sound's `audio`,
   * a piece's `music`
   */
  editor: string
  /** the item's name in the interface language, for the question */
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
  ask(name: string, document: string): Promise<LibraryUseAnswer>
  /** hand the item to the tab's editor (`library-insert`) */
  insert(tab: Tab, item: LibraryInsertItem): void
  /** `next` takes `old`'s place in the strip; `old` closes without asking about its changes */
  replace(old: Tab, next: Tab): Promise<void>
  activate(id: string): void
}

type ChooseOutcome = 'inserted' | 'new' | 'applied' | 'cancelled'

const workspaceHost: ChooseHost = {
  findTab,
  ask: askLibraryUse,
  // an editor waiting for the item as a promise (pickSvgAsset) takes it there
  insert: (tab, item) =>
    void (deliverInsert(tab.id, item) || tab.send({ type: 'library-insert', item })),
  async replace(old, next) {
    const index = workspace.tabs.indexOf(old)
    await closeTab(old, { discard: true })
    moveTab(next, index)
  },
  // the library closed back to the tab's address
  activate: (id) => activate(id, false),
}

/**
 * A chosen picture as insert mode hands it on: for the background with `into`, a pixel-art
 * pick with `pixelated: true` (libraries.md, 5)
 */
export const pictureInsert = (
  file: OfficeFile,
  pick: { pixelated?: boolean },
  into?: 'background',
): LibraryInsertItem => ({
  library: 'pictures',
  file,
  ...(into ? { into } : {}),
  ...(pick.pixelated ? { pixelated: true as const } : {}),
})

/**
 * Choose `choice` in a library opened from `origin`. `close` closes the library: back to the
 * tab an item was inserted into (its id), else its history entry giving way to the new tab's.
 * Cancel leaves it open.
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
  const from = origin.from ? host.findTab(origin.from) : undefined
  const own = from && ownEditor(from) ? from : undefined
  const answer = !own || own.untouched ? undefined : await host.ask(choice.name, own.title)
  if (answer === 'cancel') return 'cancelled'
  const make = await choice.load()
  close()
  const tab = make()
  if (!own || answer === 'new' || !tab || tab === own) return 'new'
  await host.replace(own, tab)
  return 'applied'
}
