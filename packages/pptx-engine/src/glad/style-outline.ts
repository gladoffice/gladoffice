// SPDX-License-Identifier: Apache-2.0
// A shape's own outline over the one its style refers to: what the shape's says goes first.

type Line = Record<string, unknown>

/** the children of `a:ln` that stand for each other */
const EITHER = [
  ['a:noFill', 'a:solidFill', 'a:gradFill', 'a:pattFill'],
  ['a:prstDash', 'a:custDash'],
  ['a:round', 'a:bevel', 'a:miter'],
]

export function outlineOver(style: unknown, own: unknown): { 'a:ln': Line } {
  const line = { ...(style as Line) }
  const over = { ...(own as Line) }
  for (const group of EITHER)
    if (group.some((name) => name in over)) for (const name of group) delete line[name]
  return { 'a:ln': { ...line, ...over } }
}
