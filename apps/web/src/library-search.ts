// SPDX-License-Identifier: Apache-2.0
// The libraries' search in any language (docs/spec/libraries.md, 9): the shell provides the
// template search lexicon after its first paint (main.ts); the lexicon module and its shards
// load on the first search. In the `middle-click` chunk (config/shared-helpers.ts).
import { provideSearchLexicon } from '@gladoffice/platform/search-lexicon'

export const provideLibrarySearch = (): void =>
  provideSearchLexicon(() => import('@gladoffice/templates/lexicon'))
