// SPDX-License-Identifier: Apache-2.0
// The fly-through looks of the gallery's Looks filter (docs/spec/shell.md, Home › Templates ›
// Gallery filters › Looks): its kinds, and what it does (a zoom reveal, background layers),
// derived from a template's fly-through when the catalogue is indexed, never tagged by hand.
// Plain TypeScript with no imports, so the index script runs it too.

/** the look of the templates whose fly-through is of this kind (`fly-through-strip`, `fly-through-model`…) or does this (`fly-through-reveal`, `fly-through-layers`) */
export const flyThroughLookId = (kindOrFeature: string) => `fly-through-${kindOrFeature}`

/** the features that give a look, in their order after the kinds (owner decision, 2026-11-29) */
export const FLY_THROUGH_FEATURES = ['reveal', 'layers', 'canvas-foreground'] as const

interface HasFlyThrough {
  flyThrough?: {
    kind: string
    slides?: string
    stops?: Record<string, { reveal?: unknown }>
    layers?: {
      src?: unknown
      asset?: unknown
      colors?: unknown
      pieces?: unknown
      [field: string]: unknown
    }[]
  }
}

type FlyThroughData = NonNullable<HasFlyThrough['flyThrough']>

const HAS: Record<(typeof FLY_THROUGH_FEATURES)[number], (f: FlyThroughData) => boolean> = {
  // a stop with zoom reveal (fly-through.md, 11.3)
  reveal: (f) => Object.values(f.stops ?? {}).some((stop) => stop?.reveal === true),
  // a layer that draws: a picture, an asset, colours or pieces (12.1); a theme fills such layers
  layers: (f) =>
    (f.layers ?? []).some((l) => !!l && (!!l.src || !!l.asset || !!l.colors || !!l.pieces)),
  // the slides on a 2D canvas over another kind's world (14.8)
  'canvas-foreground': (f) => f.slides === 'canvas' && f.kind !== 'canvas',
}

/**
 * The looks a template's fly-through gives it: one per kind among its document's and its pages'
 * fly-throughs, in the order met, then one per feature any of them has; none for a template
 * without a fly-through.
 */
export function flyThroughLooks(template: HasFlyThrough & { pages: HasFlyThrough[] }): string[] {
  const kinds = new Set<string>()
  const all: FlyThroughData[] = []
  for (const { flyThrough } of [template, ...template.pages])
    if (flyThrough) {
      kinds.add(flyThrough.kind)
      all.push(flyThrough)
    }
  const features = FLY_THROUGH_FEATURES.filter((feature) => all.some(HAS[feature]))
  return [...kinds, ...features].map(flyThroughLookId)
}
