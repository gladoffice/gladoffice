// SPDX-License-Identifier: Apache-2.0
const uri = 'urn:gladoffice:chart'
export const chartExtension = `<a:ext uri="${uri}"/>`

export function chartProperties(props: any) {
  const descr = props?.['@_descr']
  const legacy = descr === 'aislides-chart'
  const extensions = props?.['a:extLst']?.['a:ext']
  const appCreated = legacy || [extensions].flat().some((ext) => ext?.['@_uri'] === uri)
  return { appCreated, ...(descr && !legacy ? { descr } : {}) }
}

export function markChartXml(xml: string) {
  const frame = xml.replace(' descr="aislides-chart"', '')
  return frame.replace(/<p:cNvPr\b[^>]*?\/>|<p:cNvPr\b[^>]*>[\s\S]*?<\/p:cNvPr>/, (tag) => {
    const pair = tag.replace(/\/>$/, '></p:cNvPr>')
    return pair.replace(
      /(<\/a:extLst>\s*)?<\/p:cNvPr>$/,
      (_, end) =>
        (end ? chartExtension + end : `<a:extLst>${chartExtension}</a:extLst>`) + '</p:cNvPr>',
    )
  })
}
