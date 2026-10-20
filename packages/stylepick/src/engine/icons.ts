// SPDX-License-Identifier: Apache-2.0
/** Generated icons: library, weight, colours and names (docs/spec/stylepick.md 5.8.4, Icon). */
import { LUCIDE_STROKE, type GeneratedIcon, type ImageElement } from '@gladoffice/artboard/model'
import { ICON_NAMES } from './icon-names'
import { put } from './deco'
import { paint } from './scheme'
import type { WriteCtx } from './text'

const toPhosphor: Record<string, string> = ICON_NAMES.lucideToPhosphor
const toLucide: Record<string, string> = ICON_NAMES.phosphorToLucide

/**
 * The icon's name in `target`, always through the canonical Lucide ↔ Phosphor pair (so a
 * name already in the target library may change); null when there is no match.
 */
function nameIn(target: 'lucide' | 'phosphor', from: 'lucide' | 'phosphor', name: string) {
  // names as the editor stores them: Lucide in any case or with aliases (looked up folded),
  // Phosphor in kebab case
  const fold = name.toLowerCase().replace(/[\s_-]+/g, '')
  const kebab = name
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
  const lucide =
    from === 'lucide'
      ? toPhosphor[fold]
        ? toLucide[toPhosphor[fold]!]
        : undefined
      : toLucide[kebab]
  if (!lucide) return null
  return target === 'lucide' ? lucide : toPhosphor[lucide.replace(/-/g, '')]!
}

/** Writes an icon; true when `generated` changed (the editor regenerates it: reicon). */
export function writeIcon(el: ImageElement, ctx: WriteCtx): boolean {
  const g = el.generated
  if (g?.kind !== 'icon' || ctx.skip(el, 'generated')) return false
  const I = ctx.style.values.icons
  const before = JSON.stringify(g)
  const from = g.library ?? 'lucide'
  const name = nameIn(I.library, from, g.name)
  const next: GeneratedIcon = { ...g }
  if (name) Object.assign(next, { library: I.library, name })
  next.weight = I.weight
  next.color = paint(ctx.roles, I.role, g.color)
  next.strokeWidth = LUCIDE_STROKE[I.weight]
  if (I.accentRole) next.accent = paint(ctx.roles, I.accentRole, g.accent)
  else delete next.accent
  put(el, { generated: next }, ctx)
  return JSON.stringify(next) !== before
}
