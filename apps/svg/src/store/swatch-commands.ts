// SPDX-License-Identifier: Apache-2.0
// Changing a swatch of an opened asset (docs/spec/svg-asset-library.md, 12).
import { hexToHsl, hslToHex, recolourSwatch } from '@gladoffice/ui/swatches'
import { recolourUses } from '../model/swatches'
import type { Project, Swatch } from '../model/types'
import type { Command } from './commands'

/**
 * Sets a swatch's base (`ref` = `id`: its tones keep their HSL offset) or one tone
 * (`id.tone`), and every use that names them. `origin` is the swatch as it was when a picker
 * drag began, so the tones of a merged drag are offset from it, not from a clamped step.
 */
export function SetSwatchCommand(
  ref: string,
  color: string,
  mergeKey?: string,
  origin?: Swatch,
): Command {
  return {
    label: 'Change swatch',
    mergeKey,
    apply(project: Project) {
      const hsl = hexToHsl(color)
      const [id, tone] = ref.split('.')
      const swatches = project.swatches ?? []
      const index = swatches.findIndex((swatch) => swatch.id === id)
      if (!hsl || index < 0) return project
      const current = swatches[index]
      const value = hslToHex(hsl)
      let next: Swatch
      if (tone) {
        if (current.tones?.[tone] === undefined) return project
        next = { ...current, tones: { ...current.tones, [tone]: value } }
      } else {
        next = recolourSwatch(origin ?? current, value) as Swatch
      }
      const same = (swatch: Swatch) => JSON.stringify(swatch).toLowerCase()
      if (same(next) === same(current)) return project
      return recolourUses(
        project,
        swatches.map((swatch, i) => (i === index ? next : swatch)),
      )
    },
    invert(before) {
      return before
    },
  }
}
