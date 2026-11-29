// SPDX-License-Identifier: Apache-2.0
// The fly-through kinds as looks of the gallery's Looks filter (docs/spec/shell.md, Home › Templates ›
// Gallery filters › Looks): derived from a template's fly-through when the catalogue is indexed,
// never tagged by hand. Import-free for the Node catalogue index.

export const CANVAS_FOREGROUND_LOOK = 'fly-through-canvas-foreground'

/** the look of the templates whose fly-through is of this kind (`fly-through-strip`, `fly-through-model`…) */
export const flyThroughLookId = (kind: string) => `fly-through-${kind}`

interface HasFlyThrough {
  flyThrough?: { kind: string; slides?: string }
}

/**
 * The looks a template's fly-through gives it: one per kind among its document's and its pages'
 * fly-throughs, in the order met; none for a template without a fly-through.
 */
export function flyThroughLooks(template: HasFlyThrough & { pages: HasFlyThrough[] }): string[] {
  const looks = new Set<string>()
  for (const { flyThrough } of [template, ...template.pages])
    if (flyThrough) {
      looks.add(flyThroughLookId(flyThrough.kind))
      if (flyThrough.slides === 'canvas' && flyThrough.kind !== 'canvas')
        looks.add(CANVAS_FOREGROUND_LOOK)
    }
  return [...looks]
}
