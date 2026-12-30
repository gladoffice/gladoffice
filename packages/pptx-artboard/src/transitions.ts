// SPDX-License-Identifier: Apache-2.0
// GladOffice's transitions as PowerPoint's elements (docs/spec/motion.md, 2.11).
import { setSlideTransition, type Slide } from '@gladoffice/pptx-engine'

export const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
export const P15 = 'http://schemas.microsoft.com/office/powerpoint/2012/main'

/** The transitions of PowerPoint 2007, by the name each has there. The engine's own names are
 *  those of today's gallery, which has more, and gives each a length of its own. */
const PLAIN: Record<string, string> = {
  fade: '<p:fade/>',
  push: '<p:push dir="u"/>',
  wipe: '<p:wipe dir="l"/>',
  split: '<p:split orient="horz" dir="out"/>',
  circle: '<p:circle/>',
  cover: '<p:cover dir="l"/>',
  pull: '<p:pull dir="l"/>',
  dissolve: '<p:dissolve/>',
  zoom: '<p:zoom/>',
  random: '<p:random/>',
}

const PLAIN_ELEMENT = new RegExp(`<p:(${Object.keys(PLAIN).join('|')})\\b`)

/** The slide's Morph or PowerPoint 2007 transition; of a newer one, what it names for older
 *  versions. */
export const plainTransition = ({ bodySuffix }: Slide): string | undefined =>
  /<\w+:morph[\s/>]/.test(bodySuffix) ? 'morph' : PLAIN_ELEMENT.exec(bodySuffix)?.[1]

/** Sets it, without a speed or a length; none clears the slide's. */
export function setPlainTransition(slide: Slide, name?: string): void {
  const element = name && PLAIN[name]
  // the engine writes Push as one element with a speed, in its place in the slide
  setSlideTransition(slide, name === 'morph' ? name : element ? 'push' : 'none')
  if (element)
    slide.bodySuffix = slide.bodySuffix.replace(
      /(<p:transition\b[^>]*?) spd="\w+"([^>]*>)<p:push\b[^>]*\/>/,
      (_all, open: string, rest: string) => open + rest + element,
    )
}

/**
 * The batch-2 transitions PowerPoint 2010 (`p14`) or 2013 (`p15`) plays, as its element
 * (docs/spec/motion.md, 2.11), and the pattern import reads them back by.
 */
export const NATIVE_TRANSITIONS: Record<string, { ns: 'p14' | 'p15'; xml: string; read: RegExp }> =
  {
    'zoom-through': { ns: 'p14', xml: '<p14:flythrough/>', read: /<p14:flythrough\b/ },
    'page-curl': {
      ns: 'p15',
      xml: '<p15:prstTrans prst="pageCurlDouble"/>',
      read: /<p15:prstTrans\b[^>]*\bprst="pageCurl(?:Double|Single)"/,
    },
    curtains: {
      ns: 'p15',
      xml: '<p15:prstTrans prst="curtains"/>',
      read: /<p15:prstTrans\b[^>]*\bprst="curtains"/,
    },
    ripple: { ns: 'p14', xml: '<p14:ripple/>', read: /<p14:ripple\b/ },
    gallery: { ns: 'p14', xml: '<p14:gallery/>', read: /<p14:gallery\b/ },
    conveyor: { ns: 'p14', xml: '<p14:conveyor/>', read: /<p14:conveyor\b/ },
    cube: { ns: 'p14', xml: '<p14:prism/>', read: /<p14:prism\b/ },
    press: {
      ns: 'p15',
      xml: '<p15:prstTrans prst="peelOff"/>',
      read: /<p15:prstTrans\b[^>]*\bprst="peelOff"/,
    },
    'pop-up-page': {
      ns: 'p15',
      xml: '<p15:prstTrans prst="origami"/>',
      read: /<p15:prstTrans\b[^>]*\bprst="origami"/,
    },
  }
