// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import type { TableElement } from '../../types'
import { createGroup } from '../../utils/factory'
import { scaleSvgs } from './scaled-svg'

it("a scaled group's table keeps its borders over the whole table, a line its own size", () => {
  const table = { id: 't1', type: 'table', x: 0, y: 0, width: 900, height: 300 } as TableElement
  const node = document.createElement('div')
  node.innerHTML = `<div data-el-id="${table.id}"><div data-table><svg></svg></div></div>
    <svg width="40" height="8"></svg>`
  scaleSvgs(node, [createGroup({ children: [table] })])
  const boxes = [...node.querySelectorAll('svg')].map((svg) => svg.getAttribute('viewBox'))
  expect(boxes).toEqual(['0 0 900 300', '0 0 40 8'])
})
