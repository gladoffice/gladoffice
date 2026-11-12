// SPDX-License-Identifier: Apache-2.0
// The second selection pack (package G): Quick selection and Select subject
// (docs/spec/picture-editor.md, More selection tools); the Pen has its own pack. Quick
// selection loads when first chosen, Select subject when first run.
import type { Pack } from '../tools/context'
import { defineTool } from '../tools/registry'

export const select2: Pack = {
  tools: [defineTool('quickSelect', { load: () => import('../tools/quick-select').then((m) => m.quickSelect) })],
  commands: [
    {
      id: 'selectSubject',
      name: 'selectSubject',
      menu: 'select',
      enabled: (ctx) => !ctx.busy,
      run: async (ctx) => (await import('../tools/select2/subject')).selectSubject(ctx),
    },
  ],
  panels: [],
}
