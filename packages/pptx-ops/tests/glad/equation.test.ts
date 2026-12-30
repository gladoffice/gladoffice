// SPDX-License-Identifier: Apache-2.0
import { it, expect } from 'vitest'
import { createBlankPptx, openPptx, savePptx } from '@gladoffice/pptx-engine'
import { runTxn } from '../../src/ops/executor'
import '../../src/ops/index'
import JSZip from 'jszip'
import { equationLatex } from '../../src/equation-run'
it('insertEquation saves styled text as DrawingML and reads its LaTeX back', async () => {
  const opened = await openPptx(await createBlankPptx())
  const latex = String.raw`\textbf{Force}=\text{mass}a\textit{ in newtons}`
  expect(
    runTxn(opened, {
      ops: [
        {
          op: 'insertEquation',
          target: { slide: 0 },
          box: { x: 1, y: 1, cx: 4000000, cy: 1000000 },
          latex,
        },
      ],
    }).applied,
  ).toBe(true)
  const zip = await JSZip.loadAsync(await savePptx(opened))
  const xml = await zip.file('ppt/slides/slide1.xml')!.async('string')
  expect(xml).not.toContain('<w:')
  expect(xml).toContain('b="1"')
  expect(equationLatex({ rawXml: xml })).toBe(latex.replace('=', ' = '))
})
