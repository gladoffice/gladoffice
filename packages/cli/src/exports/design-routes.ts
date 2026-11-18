// SPDX-License-Identifier: Apache-2.0
// The design area's headless export routes (exports/types.ts; docs/spec/conversions.md,
// Headless exports): a .glad design or a .pptx deck through the Export dialog's own exports
// in the local browser, and a deck as Slides' project file. Data only, loaded at startup.
import type { ExportArea } from './types'

export const DESIGN_EXPORTS: ExportArea = {
  name: 'design',
  routes: {
    glad: ['pdf', 'png', 'jpg', 'pptx', 'html', 'hyperframes', 'zip'],
    pptx: ['pdf', 'png', 'jpg', 'glad'],
    pptm: ['glad'],
    ppsx: ['glad'],
    potx: ['glad'],
  },
  notes: [
    "glad,pptx → pdf, png, jpg (the app's export, local Chrome; png/jpg: a file per page)",
    'glad → pptx (decks and designs), html (the website: a folder zip for a site or app, else one file)',
    'glad → hyperframes, alias zip: a HyperFrames video composition, not a website',
    "pptx,pptm,ppsx,potx → glad (Slides' project file, no browser)",
  ],
  load: () => import('./design'),
}
