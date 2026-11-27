// SPDX-License-Identifier: Apache-2.0
// What the Templates panel's tiles show (docs/spec/template-semantics.md, Preview): each
// template as it is, or with the current page's content. Remembered in this browser;
// blocked storage only loses the memory.
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'

const KEY = 'gladoffice.artboard.templatePreview'

export type TilePreview = 'template' | 'content'

export const readTilePreview = (): TilePreview =>
  readLocalPref(KEY) === 'content' ? 'content' : 'template'

export const storeTilePreview = (preview: TilePreview): void => writeLocalPref(KEY, preview)
