// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { panelItemElement, type PanelItem } from './dropFiles'

const at = { x: 500, y: 400 }

it('a panel item dropped on the canvas makes its element centred near the drop point', () => {
  expect(panelItemElement({ kind: 'shape', shapeId: 'rect' }, at)).toMatchObject({
    type: 'shape',
    shapeId: 'rect',
    x: 400,
    y: 300,
  })
  expect(panelItemElement({ kind: 'text', props: { text: 'Hi' } }, at)).toMatchObject({
    type: 'text',
    text: 'Hi',
    x: 350,
    y: 380,
  })
  expect(panelItemElement({ kind: 'image', src: 'a.png', aspect: 2 }, at)).toMatchObject({
    type: 'image',
    src: 'a.png',
    naturalAspect: 2,
    x: 300,
    y: 250,
  })
  // a kind the canvas does not place (a line preset) makes nothing
  expect(panelItemElement({ kind: 'line' } as unknown as PanelItem, at)).toBeNull()
})
