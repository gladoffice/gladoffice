// SPDX-License-Identifier: Apache-2.0
// The motion showcase's labels (docs/spec/motion.md, 9.15): the Animate panel's catalogue
// (`animation/catalogue.ts`): each id's English label, its group and the groups' order.
import * as catalogue from '../catalogue'

/** what the showcase reads from a catalogue; every part optional */
export interface ShowcaseNames {
  /** an element effect's, camera move's or transition's English name */
  label(id: string): string | undefined
  /** an element effect's group (its id and English name) */
  group(id: string): { id: string; label: string } | undefined
  /** the sample the catalogue's preview plays an element effect on */
  preview(id: string): string | undefined
  /** the order of groups in the catalogue */
  order: readonly string[]
}

interface Row {
  id: string
  group: string
  label: string
  preview?: string
}

/** the parts of the catalogue module the showcase uses */
interface CatalogueModule {
  EFFECT_ROWS?: readonly Row[]
  CAMERA_ROWS?: readonly Row[]
  TRANSITION_ROWS?: readonly Row[]
  GROUP_ORDER?: readonly string[]
  GROUP_LABEL?: Readonly<Record<string, string>>
}

/** no catalogue: ids only */
export const NO_NAMES: ShowcaseNames = {
  label: () => undefined,
  group: () => undefined,
  preview: () => undefined,
  order: [],
}

/** names from a loaded catalogue module (any of its exports may be missing) */
export function namesFrom(mod: unknown): ShowcaseNames {
  if (!mod || typeof mod !== 'object') return NO_NAMES
  const m = mod as CatalogueModule
  const rows = new Map<string, Row>()
  for (const list of [m.TRANSITION_ROWS, m.CAMERA_ROWS, m.EFFECT_ROWS])
    for (const r of list ?? []) if (r && typeof r.id === 'string') rows.set(r.id, r)
  const effects = new Map((m.EFFECT_ROWS ?? []).map((r) => [r.id, r]))
  return {
    label: (id) => rows.get(id)?.label,
    group: (id) => {
      const r = effects.get(id)
      return r ? { id: r.group, label: m.GROUP_LABEL?.[r.group] ?? r.group } : undefined
    },
    preview: (id) => effects.get(id)?.preview,
    order: m.GROUP_ORDER ?? [],
  }
}

/** the names of the Animate panel's catalogue */
export const bundledNames = (): ShowcaseNames => namesFrom(catalogue)
