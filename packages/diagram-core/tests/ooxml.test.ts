// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { createDiagram, diagramFromText, MAX_DIAGRAM_NODES } from '../src'
import { dataModelXml, diagramFromData } from '../src/ooxml'

const read = (xml: string) => diagramFromData(xml, 'default')

describe('SmartArt data part (docs/spec/smartart.md, SmartArt in opened files)', () => {
  it('soft line breaks and fields keep their text and place in a node', () => {
    const xml = dataModelXml(createDiagram('basic-list', ['One']), 1, 'rId1').replace(
      '<a:t>One</a:t></a:r>',
      '<a:t>One</a:t></a:r><a:br><a:rPr lang="en-US"/></a:br><a:r><a:t>Two </a:t></a:r><a:fld id="{0}" type="slidenum"><a:rPr/><a:t>3</a:t></a:fld><a:br/><a:r><a:t>end</a:t></a:r>',
    )
    expect(read(xml)?.nodes.map((n) => n.text)).toEqual(['One\nTwo 3\nend'])
  })

  it('a file diagram past our limits keeps its drawing only', () => {
    const wide = createDiagram('basic-list', Array<string>(MAX_DIAGRAM_NODES).fill('x'))
    expect(read(dataModelXml(wide, 1, 'rId1'))?.nodes).toHaveLength(MAX_DIAGRAM_NODES)
    wide.nodes.push({ id: 'more', text: 'x', level: 0 })
    expect(read(dataModelXml(wide, 1, 'rId1'))).toBeNull()
    const deep = createDiagram('basic-list', ['x'])
    deep.nodes = Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, text: 'x', level: i }))
    expect(read(dataModelXml(deep, 1, 'rId1'))).toBeNull()
  })

  it('a right-to-left diagram says so on its root presentation point, as PowerPoint writes it', () => {
    const d = createDiagram('basic-list', ['أول', 'ثان'])
    const xml = dataModelXml(d, 1, 'rId1')
    expect(xml).toMatch(
      /<dgm:pt modelId="([^"]+)" type="pres"><dgm:prSet presAssocID="([^"]+)" presName="diagram" presStyleCnt="0"><dgm:presLayoutVars><dgm:dir val="rev"\/><dgm:resizeHandles val="exact"\/><\/dgm:presLayoutVars><\/dgm:prSet><dgm:spPr\/><\/dgm:pt>.*<dgm:cxn modelId="[^"]+" type="presOf" srcId="\2" destId="\1" srcOrd="0" destOrd="0" presId="urn:microsoft.com\/office\/officeart\/2005\/8\/layout\/default"\/>/,
    )
    expect(xml).toContain('<a:pPr rtl="1"/>')
    expect(read(xml)).toEqual(d)
    expect(dataModelXml(createDiagram('basic-list', ['One']), 1, 'rId1')).not.toContain('"pres"')
    // against its text, both ways: what the file says stays
    for (const said of [
      { ...d, rtl: false },
      { ...createDiagram('basic-list', ['One']), rtl: true },
    ])
      expect(read(dataModelXml(said, 1, 'rId1'))).toEqual(said)
    const map = { ...diagramFromText('mind-map', 'Root\n  A'), rtl: true }
    expect(diagramFromData(dataModelXml(map, 2, 'rId9'), 'hierarchy2')).toEqual(map)
  })

  it('a flowchart comes back from its Word data part', () => {
    const d = diagramFromText(
      'flowchart-down',
      '(Start)\nGood? -> [No & <never>] Start\n  [Yes] Ship\n(End)',
    )
    const xml = dataModelXml(d, 1, 'rId9')
    expect(diagramFromData(xml, 'process2')).toEqual(d)
    // laid out again in Word as something else, it is Word's
    expect(diagramFromData(xml, 'default')).toMatchObject({ layout: 'basic-list' })
    expect(
      diagramFromData(xml.replace(/<a:ext uri="https:[\s\S]*?<\/a:ext>/, ''), 'process2'),
    ).toBe(null)
    const map = diagramFromText('mind-map', 'Root\n  A\n  B')
    map.nodes[0]!.collapsed = true
    expect(diagramFromData(dataModelXml(map, 2, 'rId9'), 'hierarchy2')).toEqual(map)
  })
})
