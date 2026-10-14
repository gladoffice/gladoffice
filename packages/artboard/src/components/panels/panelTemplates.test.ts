// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import type { TemplateMeta } from '../../types'
import { panelTemplates, templateSizes } from './panelTemplates'

const meta = (id: string, category: string, width = 1920, height = 1080): TemplateMeta =>
  ({ id, name: id, category, tags: [], width, height, palette: [] }) as TemplateMeta

it('Slides offers only presentation templates, Design offers them all', () => {
  const all = [meta('a', 'presentation'), meta('b', 'poster', 1080, 1350), meta('c', 'website')]
  expect(panelTemplates(all, true).map((m) => m.id)).toEqual(['a'])
  expect(panelTemplates(all, false)).toHaveLength(3)
})

it('lists the template sizes, most common first', () => {
  const list = [meta('a', 'p'), meta('b', 'p', 1024, 768), meta('c', 'p')]
  expect(templateSizes(list)).toEqual([
    { size: '1920×1080', count: 2 },
    { size: '1024×768', count: 1 },
  ])
})
