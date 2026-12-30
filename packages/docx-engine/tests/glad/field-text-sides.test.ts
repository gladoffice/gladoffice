// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-direction-controls-ui.md, Runs by script.
import { expect, it } from 'vitest'
import { patchFieldParagraphXml } from '../../src/index'

const run = (text: string, rPr = '') => `<w:r>${rPr}<w:t xml:space="preserve">${text}</w:t></w:r>`
const RTL = '<w:rPr><w:rtl/></w:rPr>'
const FIELD = '<w:fldSimple w:instr=" SEQ Table "><w:r><w:t>1</w:t></w:r></w:fldSimple>'

it('right-to-left text typed in a caption or a line of a table of contents is marked', () => {
  const caption = (title: string) =>
    `<w:p><w:pPr><w:bidi/></w:pPr>${run('Table ')}${FIELD}${title}</w:p>`
  const typed = (title: string, left: string) =>
    patchFieldParagraphXml(caption(title), { left, opened: { left: 'Table 1 Old' } })
  expect(typed(run(' Old'), 'Table 1 Old שלום ABC')).toBe(
    caption(`${run(' Old')}${run(' שלום ', RTL)}${run('ABC')}`),
  )
  const [LOOK, BOTH] = ['', '<w:rtl/>'].map(
    (rtl) => `<w:rPr><w:b/>${rtl}<w:lang w:val="en-US"/></w:rPr>`,
  )
  expect(typed(run(' Old', LOOK), 'Table 1 שלום')).toBe(caption(run(' ', LOOK) + run('שלום', BOTH)))
  const line = (title: string) => `<w:p>${title}<w:r><w:tab/></w:r>${run('3')}</w:p>`
  expect(patchFieldParagraphXml(line(run('One')), { left: 'One שלום' })).toBe(
    line(run('One ') + run('שלום', RTL)),
  )
})
