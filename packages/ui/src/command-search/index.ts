// SPDX-License-Identifier: Apache-2.0
// What an editor's command search adapter uses (docs/spec/command-search.md, The index and the
// adapters). An adapter is loaded on use, so none of this is in a first open.
export type { CommandSearchHost, CommandSearchSource, SearchCommand } from './types'
export { commandSelector, isShown, waitForElement } from './reveal'
export { domSource, drawnOffscreen, type DomSourceOptions } from './dom'
