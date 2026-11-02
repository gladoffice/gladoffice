// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { resolveLayout } from '../../layout/resolve'
import type { GroupElement, Page } from '../../types'
import { createText } from '../../utils/factory'
import { storedMeasure } from '../responsive/measure'
import { dropTarget } from './flowDrag'
import { flowOf } from './flowMove.svelte'

const say = (id: string) =>
  createText({ id, x: 0, y: 0, width: 200, height: 40, text: 'نص', autoHeight: false, layout: { width: 'fixed', height: 'fixed' } })

const row: GroupElement = {
  id: 'row',
  type: 'group',
  x: 0,
  y: 0,
  width: 1440,
  height: 40,
  rotation: 0,
  opacity: 1,
  children: [say('a'), say('b'), say('c')],
  autoLayout: { direction: 'row', gap: 10, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' },
  layout: { width: 'fill', height: 'hug' },
}
const page: Page = {
  id: 'p',
  name: 'Page',
  elements: [row],
  autoLayout: { direction: 'column', gap: 0, padding: { t: 0, r: 0, b: 0, l: 0 }, align: 'start', justify: 'start' },
} as Page

describe('drag to reorder on a right-to-left page', () => {
  it('a drop in a right-to-left row lands by reading order', () => {
    const { boxes } = resolveLayout(page, 1440, storedMeasure, { designWidth: 1440, kind: 'site', rtl: true })
    const pageBox = { x: 0, y: 0, width: 1440, height: 900 }
    const flow = flowOf(page, row, row.children, boxes, pageBox, true)
    expect(flow.spec?.rtl).toBe(true)
    // a is drawn rightmost; a drop just left of b (b's reading end) lands after b
    const b = boxes.get('b')!
    const t = dropTarget(flow.kids, flow.spec!, { x: b.x - 2, y: b.y + 10 }, 'a')
    expect(t.index).toBe(1)
    // a drop at the right edge lands first
    expect(dropTarget(flow.kids, flow.spec!, { x: 1430, y: b.y + 10 }, 'c').index).toBe(0)
  })
})
