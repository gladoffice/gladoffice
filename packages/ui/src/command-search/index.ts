// SPDX-License-Identifier: Apache-2.0
// What an editor's command search adapter uses (docs/spec/command-search.md, The index and the
// adapters). An adapter is loaded on use, so none of this is in a first open.
export type {
  CommandPlace,
  CommandSearchProvider,
  CommandSearchSource,
  SearchCommand,
} from './types'
export {
  commandSelector,
  isShown,
  menuBarCommands,
  revealInToolbar,
  revealMenuBarRow,
  waitForElement,
} from './reveal'
export { revealFileMenuRow } from './file-menu'
export { domSource, drawnOffscreen, type DomSourceOptions } from './dom'
