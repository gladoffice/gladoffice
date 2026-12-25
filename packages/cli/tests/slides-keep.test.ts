// SPDX-License-Identifier: Apache-2.0
// `slides apply` on a deck from PowerPoint leaves what an op does not name (docs/spec/pptx-mapping.md,
// A changed shape keeps its own XML).
import { readFileSync, writeFileSync } from 'node:fs'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { applyOk, businessDeck, part } from './slides-ops-helpers'

const SLIDE = 'ppt/slides/slide5.xml'
const STYLE =
  '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef>' +
  '<a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>'
const run = (text: string, props = '') =>
  `<a:r><a:rPr lang="de-DE" altLang="en-US"${props}/><a:t>${text}</a:t></a:r>`
const BOX =
  '<p:sp><p:nvSpPr><p:cNvPr id="940" name="Box" descr="What it shows"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>' +
  '<p:spPr><a:xfrm><a:off x="914400" y="3657600"/><a:ext cx="3657600" cy="914400"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>' +
  '<a:solidFill><a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr></a:solidFill><a:ln w="19050"><a:solidFill><a:schemeClr val="tx2"/></a:solidFill></a:ln></p:spPr>' +
  `${STYLE}<p:txBody><a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${run('Plan ', ' b="1"')}${run('for 2027')}</a:p></p:txBody></p:sp>`

/** the box's XML after `ops`, without the id PowerPoint 2016 gives a changed shape */
async function after(ops: object[]): Promise<string> {
  const { file } = businessDeck()
  const zip = await JSZip.loadAsync(readFileSync(file))
  const slide = await zip.file(SLIDE)!.async('string')
  zip.file(SLIDE, slide.replace('</p:spTree>', `${BOX}</p:spTree>`))
  writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }))
  await applyOk(
    file,
    ops.map((op) => ({ ...op, target: { slide: 4, el: 'Box' } })),
  )
  const saved = await part(file, SLIDE)
  const at = saved.indexOf('<p:cNvPr id="940"')
  return saved
    .slice(saved.lastIndexOf('<p:sp>', at), saved.indexOf('</p:sp>', at) + 7)
    .replace(/<a:extLst>.*?<\/a:extLst>/, '')
    .replace('></p:cNvPr>', '/>')
}

it('slides apply moves and fills a shape in its own XML', async () => {
  expect(
    await after([
      { op: 'setTransform', offset: { x: 1000000, y: 3657600, cx: 3657600, cy: 914400 } },
      { op: 'setFill', fill: '#12AB34' },
    ]),
  ).toBe(
    BOX.replace('x="914400"', 'x="1000000"').replace(
      '<a:schemeClr val="accent2"><a:lumMod val="75000"/></a:schemeClr>',
      '<a:srgbClr val="12AB34"/>',
    ),
  )
})

it('slides apply keeps the runs and the language of a text it types into', async () => {
  expect(await after([{ op: 'findReplace', find: '2027', replace: '2028' }])).toBe(
    BOX.replace('2027', '2028'),
  )
})
