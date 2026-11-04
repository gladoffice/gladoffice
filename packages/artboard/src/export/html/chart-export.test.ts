// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { strFromU8, unzipSync } from 'fflate'
import { createDocument } from '../../utils/factory'
import { createChart } from '../../chart/data'
import { chartRendererLoaded } from '../../chart/render'
import { exportHtml } from './bundle'

it('HTML export keeps charts before their first render', async () => {
  expect(chartRendererLoaded()).toBe(false)
  const doc = createDocument({ width: 1920, height: 1080 })
  doc.pages[0]!.elements = [createChart()]
  const blob = await exportHtml(doc, undefined, { format: 'folder' })
  const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()))
  const holder = document.createElement('div')
  holder.innerHTML = strFromU8(zip['index.html']!)
  expect(holder.querySelector('[data-chart] svg')).not.toBeNull()
  expect(holder.querySelector('[data-chart]')?.textContent).toContain('Series 1')
}, 30000)
