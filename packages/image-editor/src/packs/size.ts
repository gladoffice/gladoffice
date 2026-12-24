// SPDX-License-Identifier: Apache-2.0
// The size pack: Image size… and Canvas size… in the Image menu (docs/spec/image-editor.md, Full picture
// editor → Formats). Its dialog and the resizing load when the command is first chosen.
import { loadOnUse } from '../editor/load-on-use'
import type { Pack } from '../tools/context'

export const size: Pack = {
  tools: [],
  commands: [
    {
      id: 'imageSize',
      name: 'imageSize',
      menu: 'image',
      dialog: true,
      shortcut: ['Mod+Alt+I'],
      run: async (ctx) => ctx.dialog((await (await loadOnUse()).imageSize()).default, {}),
    },
    // Canvas size… (docs/spec/image-editor.md, Start card and canvas size)
    {
      id: 'canvasSize',
      name: 'canvasSize',
      menu: 'image',
      dialog: true,
      shortcut: ['Mod+Alt+C'],
      run: async (ctx) => ctx.dialog((await (await loadOnUse()).canvasSize()).default, {}),
    },
  ],
  panels: [],
}
