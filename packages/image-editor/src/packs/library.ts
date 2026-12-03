// SPDX-License-Identifier: Apache-2.0
// The image library pack: Insert from image library in the Image menu
// (docs/spec/image-editor.md, Image library). Only the Image tab has it: the command asks the
// host (the shell) to open its image library to insert here; the chosen picture comes back
// through the tab's `insertLibraryItem` (library/actions.ts).
import type { Pack } from '../tools/context'

/** the pack for a host that opens its image library to insert into this tab */
export const libraryPack = (openLibrary: () => void): Pack => ({
  tools: [],
  commands: [
    {
      id: 'libraryInsert',
      name: 'libraryInsert',
      menu: 'image',
      dialog: true,
      run: () => openLibrary(),
    },
  ],
  panels: [],
})
