// SPDX-License-Identifier: Apache-2.0
// The image library pack: Insert from image library in the Image menu
// (docs/spec/image-editor.md, Image library). The browser and the library module load on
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
