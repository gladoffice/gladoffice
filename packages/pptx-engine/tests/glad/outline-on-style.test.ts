// SPDX-License-Identifier: Apache-2.0
// A shape's own outline that says only some properties, over the outline of its style.
import { expect, it } from 'vitest'
import { parseSlide } from '../../src/parse'
import { parseTheme } from '../../src/theme'
import type { TextElement } from '../../src/types'

const theme = parseTheme(
  '<a:theme xmlns:a="a"><a:themeElements><a:clrScheme name="c"><a:accent1><a:srgbClr val="4472C4"/></a:accent1></a:clrScheme>' +
    '<a:fmtScheme name="f"><a:lnStyleLst><a:ln w="6350"/><a:ln w="25400" cap="rnd"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>' +
    '<a:prstDash val="dash"/></a:ln></a:lnStyleLst></a:fmtScheme></a:themeElements></a:theme>',
)
const strokeOf = (outline: string) =>
  (
    parseSlide({
      path: 'ppt/slides/slide1.xml',
      slideXml:
        '<p:sld xmlns:p="p" xmlns:a="a"><p:cSld><p:spTree><p:nvGrpSpPr/><p:grpSpPr/>' +
        '<p:sp><p:nvSpPr><p:cNvPr id="2" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/>' +
        `<a:ext cx="9" cy="9"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${outline}</p:spPr>` +
        '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef></p:style></p:sp></p:spTree></p:cSld></p:sld>',
      ctx: { theme },
    }).elements[0] as TextElement
  ).stroke

it('an outline with only a width, a dash or a colour takes the rest from the style', () => {
  const style = {
    fill: { type: 'solid', color: '#4472C4' },
    width: 25400,
    dash: 'dash',
    cap: 'round',
  }
  expect(strokeOf('')).toEqual(style)
  expect(strokeOf('<a:ln w="50800"/>')).toEqual({ ...style, width: 50800 })
  expect(strokeOf('<a:ln><a:prstDash val="dot"/></a:ln>')).toEqual({ ...style, dash: 'dot' })
  const red = { type: 'solid', color: '#FF0000' }
  expect(
    strokeOf('<a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:custDash/></a:ln>'),
  ).toEqual({ fill: red, width: 25400, cap: 'round' })
  expect(strokeOf('<a:ln w="50800"><a:noFill/></a:ln>')).toBeUndefined()
})
