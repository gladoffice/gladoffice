// SPDX-License-Identifier: Apache-2.0
// The size pack: Image size… in the Image menu (docs/spec/picture-editor.md, Full picture
// editor → Formats). Its dialog and the resizing load when the command is first chosen.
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
      run: async (ctx) => ctx.dialog((await import('../size/ImageSize.svelte')).default, {}),
    },
  ],
  panels: [],
}
