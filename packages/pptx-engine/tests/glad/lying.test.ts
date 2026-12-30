// SPDX-License-Identifier: Apache-2.0
// A turned member of groups scaled unevenly (docs/spec/pptx-mapping.md).
import { expect, it } from 'vitest'
import {
  groupMemberSlideTransform,
  type GroupElement,
  type SlideElement,
} from '../../src/glad/index'

const turned = (deg: number) => ({ rot: deg * 60000, flipH: false, flipV: false })

it('the sides change places group by group, not by the angle on the slide', () => {
  const space = { x: 0, y: 0, cx: 1000, cy: 1000 }
  const group = (cx: number, deg: number, children: SlideElement[]) =>
    ({
      type: 'group',
      transform: { offset: { ...space, cx }, ...turned(deg) },
      childOffset: space,
      children,
    }) as unknown as GroupElement
  const shape = {
    type: 'shape',
    transform: { offset: { x: 450, y: 475, cx: 100, cy: 50 }, ...turned(-20) },
  } as unknown as SlideElement
  const inner = group(1000, 60, [shape])
  const { offset, rot } = groupMemberSlideTransform(group(2000, 0, [inner]), [inner, shape])
  // the inner group lies on its side, the shape in it does not: the height is doubled, as drawn
  expect(offset).toEqual({ x: 950, y: 450, cx: 100, cy: 100 })
  expect(rot).toBe(40 * 60000)
})
