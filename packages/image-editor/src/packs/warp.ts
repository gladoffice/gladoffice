// SPDX-License-Identifier: Apache-2.0
// The warp pack (package H): Mesh warp (a Move tool mode), Liquify (a Filter menu command; a
// full-canvas mode) and the smudge's Finger painting option (docs/spec/image-editor.md,
// Warps). Each loads on first use.
import type { Pack } from '../tools/context'

export const warp: Pack = {
  tools: [],
  panels: [],
  modes: [
    {
      id: 'meshWarp',
      name: 'warp',
      tool: 'move',
      shortcut: ['Mod+Shift+R'],
      load: () => import('../warp/mesh').then((m) => m.meshWarp),
    },
  ],
  commands: [
    {
      id: 'liquify',
      name: 'liquify',
      menu: 'filter',
      dialog: true,
      shortcut: ['Mod+Shift+X'],
      enabled: (ctx) => !ctx.doc.layer.kind,
      run: async (ctx, surface = ctx.doc.captureSurface()) => {
        const { liquify } = await import('../warp/liquify.svelte')
        if (surface.target() === ctx.doc.layer) ctx.enterMode?.(liquify(ctx))
      },
    },
  ],
  options: [
    { tool: 'smudge', load: () => import('../warp/FingerOption.svelte').then((m) => m.default) },
  ],
}
