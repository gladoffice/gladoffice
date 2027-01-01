// SPDX-License-Identifier: Apache-2.0
// Texts of a chart without properties of their own take the chart's (docs/spec/docs-word-fidelity.md).
import { expect, it } from 'vitest'
import { parseChartPartXml } from '../../src/index'

const font = (size: number, more = '', color = '') =>
  `<a:p><a:pPr><a:defRPr sz="${size}"${more}>${color && `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`}</a:defRPr></a:pPr>`
const heading = (size: number, text: string) =>
  `<c:title><c:tx><c:rich>${font(size, ' b="0"')}<a:r><a:t>${text}</a:t></a:r></a:p></c:rich></c:tx></c:title>`
const read = (chartText = '') =>
  parseChartPartXml(
    '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" ' +
      'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      `<c:chart>${heading(1400, 'Sales')}<c:plotArea><c:barChart><c:barDir val="col"/><c:ser><c:idx val="0"/>` +
      '<c:dLbls><c:showVal val="1"/><c:showCatName val="0"/><c:showPercent val="0"/></c:dLbls>' +
      '<c:val><c:numRef><c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="2"/>' +
      '<c:pt idx="0"><c:v>3</c:v></c:pt><c:pt idx="1"><c:v>7</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>' +
      '<c:gapWidth val="219"/><c:overlap val="-27"/><c:axId val="1"/></c:barChart>' +
      `<c:catAx><c:axId val="1"/><c:axPos val="b"/>${heading(900, 'Year')}<c:crossAx val="2"/></c:catAx>` +
      `</c:plotArea><c:legend/></c:chart>${chartText}</c:chartSpace>`,
    'p',
    null,
  )!

it('the bar gap and overlap and the weight of the titles are read', () => {
  const chart = read()
  expect(chart).toMatchObject({ gapWidth: 219, overlap: -27, titleRegular: true })
  expect(chart.xAxis?.titleFont).toEqual({ fontPt: 9, bold: false })
})

it("the legend, the axes and the value labels take the chart's own text, a title keeps its size", () => {
  const chart = read(`<c:txPr>${font(1200, '', 'FFFFFF')}</a:p></c:txPr>`)
  expect(chart).toMatchObject({ legendFontPt: 12, legendColor: 'FFFFFF', titleFontPt: 14 })
  expect(chart.xAxis).toMatchObject({ fontPt: 12, color: 'FFFFFF' })
  expect(chart.dataLabels).toEqual({ val: true, fontPt: 12, color: 'FFFFFF' })
})
