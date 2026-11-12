// SPDX-License-Identifier: Apache-2.0
// The picture library pack: Insert from picture library in the Image menu
// (docs/spec/picture-editor.md, Picture library). The browser and the library module load on
// first use.
import type { Pack } from '../tools/context'

export const library: Pack = {
  tools: [],
  commands: [
    {
      id: 'libraryInsert',
      name: 'libraryInsert',
      menu: 'image',
      dialog: true,
      run: async (ctx) => (await import('../library/actions')).insertFromLibrary(ctx),
    },
  ],
  panels: [],
}
