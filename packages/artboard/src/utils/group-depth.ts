// SPDX-License-Identifier: Apache-2.0
/**
 * Groups nest at most 64 deep (docs/spec/editors.md, schema 3): the cap PowerPoint import
 * keeps (pptx-engine), the deepest a .glad file may hold and the deepest grouping makes.
 */
export const MAX_GROUP_DEPTH = 64

/** How many groups deep an element is: 0 for anything but a group. */
export function groupDepth(el: { type: string; children?: unknown }): number {
  if (el.type !== 'group' || !Array.isArray(el.children)) return 0
  let deepest = 0
  for (const child of el.children as { type: string; children?: unknown }[])
    deepest = Math.max(deepest, groupDepth(child))
  return deepest + 1
}
