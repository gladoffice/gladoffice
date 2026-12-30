// SPDX-License-Identifier: Apache-2.0
// p:timing stands after p:transition and before the slide's own p:extLst, whatever wrote it and
// whatever the slide had; PowerPoint repairs a file that has it inside p:cSld.
import { expect, it } from 'vitest'
import {
  addNarration,
  createBlankPptx,
  openPptx,
  patchSlideXml,
  savePptx,
  setSlideAnimations,
} from '../../src/glad'

const EXT = '<p:extLst><p:ext uri="{X}"/></p:extLst>'
const TRANSITION = '<p:transition spd="slow"><p:fade/></p:transition>'
const WRAPPED =
  '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" Requires="p14">' +
  `<p:transition p14:dur="900"><p:fade/></p:transition></mc:Choice><mc:Fallback>${TRANSITION}</mc:Fallback></mc:AlternateContent>`
const EMPTY_TIMING =
  '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"/></p:par></p:tnLst></p:timing>'
const wave = { bytes: new Uint8Array(200), ext: 'wav', durationMs: 1000 }

/** the slide's children after its shapes, in order */
function order(xml: string): string[] {
  const cSldEnd = xml.indexOf('</p:cSld>')
  expect(xml.slice(0, cSldEnd)).not.toContain('<p:timing')
  let rest = xml.slice(cSldEnd + '</p:cSld>'.length)
  const names: string[] = []
  for (let m; (m = /^\s*<([\w:]+)\b[^>]*?(\/?)>/.exec(rest));) {
    names.push(m[1]!)
    const end = m[2] ? m[0].length : rest.lastIndexOf(`</${m[1]}>`) + m[1]!.length + 3
    rest = rest.slice(end)
  }
  return names
}

it.each([
  ['nothing beside it', '', '', ['p:clrMapOvr', 'p:timing']],
  ["the shapes' extLst", EXT, '', ['p:clrMapOvr', 'p:timing']],
  ['a transition', EXT, TRANSITION, ['p:clrMapOvr', 'p:transition', 'p:timing']],
  ['a wrapped transition', EXT, WRAPPED, ['p:clrMapOvr', 'mc:AlternateContent', 'p:timing']],
  ["the slide's own extLst", EXT, EXT, ['p:clrMapOvr', 'p:timing', 'p:extLst']],
  ['both', EXT, TRANSITION + EXT, ['p:clrMapOvr', 'p:transition', 'p:timing', 'p:extLst']],
  ['a timing that holds nothing', EXT, EMPTY_TIMING, ['p:clrMapOvr', 'p:timing']],
  [
    'a transition that has the only extLst',
    '',
    TRANSITION.replace('</p:transition>', `${EXT}</p:transition>`),
    ['p:clrMapOvr', 'p:transition', 'p:timing'],
  ],
])('a narration on a slide with %s', async (_name, inside, after, expected) => {
  for (const animated of [false, true]) {
    const opened = await openPptx(await createBlankPptx())
    const slide = opened.deck.slides[0]!
    slide.bodySuffix = slide.bodySuffix
      .replace(/<p:clrMapOvr>[\s\S]*?<\/p:clrMapOvr>/, '')
      .replace(
        '</p:cSld>',
        `${inside}</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${after}`,
      )
    if (animated) {
      setSlideAnimations(slide, [
        { spid: 2, effect: 'fade', trigger: 'onClick', durationMs: 500, delayMs: 0 },
      ])
      expect(order(patchSlideXml(slide))).toEqual(expected)
    }
    // the second one takes the first one's place, and with it a timing that held nothing else
    for (let i = 0; i < 2; i++) {
      expect(addNarration(opened, 0, wave)).not.toBeNull()
      expect(order(patchSlideXml(opened.deck.slides[0]!))).toEqual(expected)
    }
    const again = await openPptx(await savePptx(opened))
    expect(order(again.deck.slides[0]!.bodySuffix)).toEqual(expected)
  }
})
