// SPDX-License-Identifier: Apache-2.0
// What the Templates panel's tiles show (docs/spec/template-semantics.md, Preview): each
// template as it is, or with the current page's content. Remembered in this browser;
// blocked storage only loses the memory.

const KEY = 'gladoffice-template-preview'

export type TilePreview = 'template' | 'content'

export function readTilePreview(): TilePreview {
  try {
    return localStorage.getItem(KEY) === 'content' ? 'content' : 'template'
  } catch {
    return 'template'
  }
}

export function storeTilePreview(preview: TilePreview): void {
  try {
    localStorage.setItem(KEY, preview)
  } catch {
    // storage blocked: the choice lasts until the panel closes
  }
}
