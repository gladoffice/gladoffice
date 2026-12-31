// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md: the alternative text on a shape's label.
import { expect, it } from 'vitest'
import { shapeAlt, withShapeAlt } from '../src/alt-text'

const label = (id: number, inside = '') => `<p:cNvPr id="${id}" name="n" descr="Private"/>${inside}`

it('every version of a shape takes the text, and nothing inside it does', () => {
  const inner = `<mc:AlternateContent><mc:Choice Requires="a">${label(3)}</mc:Choice><mc:Fallback>${label(4)}</mc:Fallback></mc:AlternateContent>`
  const xml = `<mc:AlternateContent><mc:Choice Requires="cx1">${label(1, inner)}</mc:Choice><mc:Fallback>${label(2)}</mc:Fallback></mc:AlternateContent>`
  const marked = withShapeAlt(xml, '')
  expect(shapeAlt(marked)).toBe('')
  expect(marked.match(/id="\d" name="n" descr/g)).toEqual([
    'id="3" name="n" descr',
    'id="4" name="n" descr',
  ])
  const told = withShapeAlt(marked, 'Public "results"\nof May')
  expect(told.match(/Public &quot;results&quot;&#10;of May/g)).toHaveLength(2)
  expect(told).not.toContain('decorative')
  expect(shapeAlt(told)).toBe('Public "results"\nof May')
})
