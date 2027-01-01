// SPDX-License-Identifier: Apache-2.0
// The design critic's findings from the Alpha trial of 2026-12-11 (docs/spec/agent-editors.md,
// Design critic): form control labels on their band, and sections or cards left empty.
import { describe, expect, it } from 'vitest'
import type { CanvasElement, GroupElement } from '../types'
import { createDocument, createFormControl, createShape, createText } from '../utils/factory'
import { critiqueDesign, estimateLayouter, type CriticCheck } from './critic'

function site(elements: CanvasElement[]) {
  const d = createDocument({ width: 1440, height: 900 })
  d.kind = 'site'
  d.pages[0]!.background = '#ffffff'
  d.pages[0]!.elements = elements
  return d
}

const found = (elements: CanvasElement[], check: CriticCheck) =>
  critiqueDesign(site(elements), { layouter: estimateLayouter })
    .filter((i) => i.check === check)
    .map((i) => i.ids[0])

const text = (partial: Parameters<typeof createText>[0]) =>
  createText({ fontSize: 40, color: '#111111', ...partial })

const group = (
  id: string,
  children: CanvasElement[],
  role: 'section' | 'item',
  box: Partial<GroupElement> = {},
): GroupElement => ({
  id,
  type: 'group',
  role,
  x: 0,
  y: 0,
  width: 1440,
  height: 400,
  rotation: 0,
  opacity: 1,
  children,
  ...box,
})

describe('design critic: forms and empty sections', () => {
  it("contrast measures a form control's label on the band behind it and a button's caption on its fill", () => {
    const band = createShape({ id: 'band', x: 0, y: 0, width: 1440, height: 600, fill: '#2b2b2b' })
    const field = createFormControl('text', { id: 'field', label: 'Your name', x: 100, y: 100 })
    const button = createFormControl('button', {
      id: 'send',
      label: 'Send',
      x: 100,
      y: 300,
      fill: '#2b2b2b',
      color: '#ffffff',
    })
    const pale = createFormControl('email', { id: 'pale', label: 'Email', x: 100, y: 700 })
    expect(found([band, field, button, pale], 'contrast')).toEqual(['field'])
  })

  it('hollow-box flags a section or card that holds no content and passes one with text', () => {
    const ground = (id: string) =>
      createShape({ id, x: 0, y: 0, width: 1440, height: 400, fill: '#eeeeee' })
    const empty = group('empty', [ground('g1')], 'section')
    const full = group(
      'full',
      [ground('g2'), text({ id: 't', text: 'Opening hours', x: 100, y: 100, width: 600 })],
      'section',
      { y: 450 },
    )
    const shape = createShape({ id: 'g3', x: 0, y: 0, width: 400, height: 300, fill: '#dddddd' })
    const card = group('card', [shape], 'item', { y: 900, width: 400, height: 300 })
    // a card is hollow beside a card that holds text; alone it is a drawing's part
    const filled = group('filled', [text({ id: 'price', text: '£5.50', width: 300 })], 'item', {
      x: 500,
      y: 900,
      width: 400,
      height: 300,
    })
    expect(found([empty, full, card, filled], 'hollow-box').sort()).toEqual(['card', 'empty'])
    expect(found([card], 'hollow-box')).toEqual([])
  })

  it('not-responsive names a website page without auto layout, and only that', () => {
    const issues = (kind: 'site' | 'app' | 'deck', laid: boolean) => {
      const d = site([text({ id: 't', text: 'Opening hours' })])
      d.kind = kind
      if (laid) d.pages[0]!.autoLayout = { direction: 'column' } as never
      return critiqueDesign(d, { layouter: estimateLayouter }).filter(
        (i) => i.check === 'not-responsive',
      )
    }
    const found = issues('site', false)
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ severity: 'info', page: 0 })
    expect(found[0]!.fix).toContain('makePageResponsive {"page": 0}')
    expect(issues('site', true)).toEqual([])
    expect(issues('app', false)).toEqual([])
    expect(issues('deck', false)).toEqual([])
  })
})
