// SPDX-License-Identifier: Apache-2.0
// Pictures of SmartArt points laid out from the data (docs/spec/pptx-mapping.md, Charts, SmartArt).
import { describe, expect, it } from 'vitest'
import { layoutDiagramFallback } from '../../src/parse'

const picture = '<dgm:spPr><a:blipFill><a:blip r:embed="rId1"/></a:blipFill></dgm:spPr>'
const point = (id: string, spPr = '') =>
  `<dgm:pt modelId="${id}">${spPr}<dgm:t><a:bodyPr/><a:p><a:r><a:t>${id}</a:t></a:r></a:p></dgm:t></dgm:pt>`
/** the root point Top, with a picture, over Under */
const data =
  '<dgm:dataModel xmlns:dgm="d" xmlns:a="a" xmlns:r="r"><dgm:ptLst><dgm:pt modelId="doc" type="doc"/>' +
  `${point('Top', picture)}${point('Under')}</dgm:ptLst><dgm:cxnLst>` +
  '<dgm:cxn srcId="doc" destId="Top" srcOrd="0"/><dgm:cxn srcId="Top" destId="Under" srcOrd="0"/>' +
  '</dgm:cxnLst></dgm:dataModel>'

/** the fill of each shape by its text, one without text as '' */
const fills = (layout: string, media: [string, string][] = [['rId1', 'ppt/media/a.png']]) =>
  layoutDiagramFallback(data, { mediaRels: new Map(media) }, 9144000, 5000000, layout).map((s) => {
    const { fill, text } = s as unknown as {
      fill?: { type: string }
      text?: { paragraphs: { runs: { text: string }[] }[] }
    }
    return [text?.paragraphs.flatMap((p) => p.runs.map((r) => r.text)).join('') ?? '', fill?.type]
  })

describe('a picture on a SmartArt point laid out from its data', () => {
  it('stays off its child and the connector between them', () => {
    expect(fills('lProcess1')).toEqual([
      ['Top', 'image'],
      ['', 'solid'],
      ['Under', 'solid'],
    ])
  })

  it('that the file has not got leaves the point its own colour', () => {
    expect(fills('lProcess1', [])[0]).toEqual(['Top', 'solid'])
  })

  it('shows in picture strips and in a radial layout', () => {
    expect(fills('PictureStrips')).toContainEqual(['', 'image'])
    expect(fills('radial1')).toContainEqual(['Top', 'image'])
    expect(fills('radial1')).toContainEqual(['Under', 'solid'])
  })
})
