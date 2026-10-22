// SPDX-License-Identifier: Apache-2.0
// PowerPoint's own transitions for GladOffice's batch-2 ones (docs/spec/motion.md, 2.11).

export const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main'
export const P15 = 'http://schemas.microsoft.com/office/powerpoint/2012/main'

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
