// SPDX-License-Identifier: Apache-2.0
/** Shell-level overlays that editors can also ask for (Ctrl+K inside an editor). */
export const ui = $state<{
  aiOpen: boolean
  paletteOpen: boolean
  aboutOpen: boolean
  /** a template link to show on Home: a template's id, or none for the gallery */
  templateLink: { id?: string; category?: string } | undefined
}>({ aiOpen: false, paletteOpen: false, aboutOpen: false, templateLink: undefined })
