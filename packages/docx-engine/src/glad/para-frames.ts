// SPDX-License-Identifier: Apache-2.0
// The frame of a body paragraph as Word lays it out (docs/spec/docs-word-fidelity.md, 18).
import type { ParaFrame, ParaFormat, SectionSettings, StyleInfo } from '../types'
import { attrsOf, findChild, type XNode } from '../xml-utils'

const WRAPS = ['none', 'around', 'through', 'notBeside', 'auto', 'tight'] as const
const ANCHORS = ['page', 'margin', 'text'] as const
const X_ALIGNS = ['left', 'center', 'right', 'inside', 'outside'] as const
const Y_ALIGNS = ['top', 'center', 'bottom', 'inside', 'outside', 'inline'] as const

/** the w:framePr attributes a style (or a paragraph) sets itself */
export function ownFrameAttrs(node: XNode) {
  const framePr = findChild(findChild(node, 'w:pPr') ?? {}, 'w:framePr')
  return framePr && attrsOf(framePr)
}

/** the w:framePr attributes of the style, each from the nearest style of the chain that has it */
function styleFrameAttrs(id: string | undefined, styles: ReadonlyMap<string, StyleInfo>) {
  let attrs: Record<string, string> = {}
  const seen = new Set<string>()
  for (let s = id ? styles.get(id) : undefined; s && !seen.has(s.styleId);) {
    seen.add(s.styleId)
    attrs = { ...s.frameAttrs, ...attrs }
    s = s.basedOn ? styles.get(s.basedOn) : undefined
  }
  return attrs
}

function frameOf(a: Record<string, string>): ParaFrame | undefined {
  const num = (k: string) => parseInt(a[k] ?? '', 10) || 0
  const one = <T extends string>(k: string, values: readonly T[]) =>
    values.find((v) => v === a[k]) as T | undefined
  const w = num('w:w')
  const h = num('w:h')
  const x = num('w:x')
  const y = num('w:y')
  // Word takes a numeric place, also 0, over an aligned one, and aligns nothing to the text
  const xAlign = a['w:x'] === undefined ? one('w:xAlign', X_ALIGNS) : undefined
  const yAlign =
    a['w:y'] !== undefined || a['w:vAnchor'] === 'text' || a['w:yAlign'] === 'inline'
      ? undefined
      : one('w:yAlign', Y_ALIGNS)
  if (w <= 0 && h <= 0 && !x && !y && !xAlign && !yAlign) return undefined
  // without an anchor Word measures a number from the page and aligns in the margins
  const hAnchor = one('w:hAnchor', ANCHORS) ?? (x ? 'page' : 'margin')
  const vAnchor =
    one('w:vAnchor', ANCHORS) ?? (yAlign || (y && a['w:yAlign']) ? 'margin' : y ? 'page' : 'text')
  const hSpace = num('w:hSpace')
  const vSpace = num('w:vSpace')
  const lock = a['w:anchorLock']
  return {
    ...(w > 0 ? { wTwips: w } : {}),
    ...(h > 0 ? { hTwips: h, hRule: a['w:hRule'] === 'exact' ? 'exact' : 'atLeast' } : {}),
    xTwips: x,
    yTwips: y,
    hAnchor,
    vAnchor,
    wrap: one('w:wrap', WRAPS) ?? 'around',
    ...(hSpace > 0 ? { hSpaceTwips: hSpace } : {}),
    ...(vSpace > 0 ? { vSpaceTwips: vSpace } : {}),
    ...(xAlign ? { xAlign } : {}),
    ...(yAlign ? { yAlign } : {}),
    ...(lock === '1' || lock === 'true' ? { anchorLock: true } : {}),
  }
}

/** A frame past the middle of its column: the text has more room on its left. */
function onRight(frame: ParaFrame, section: SectionSettings | undefined) {
  if (!section || section.columns > 1 || !frame.wTwips || frame.xAlign) return false
  const column = section.pageWidth - section.marginLeft - section.marginRight
  const left = frame.xTwips - (frame.hAnchor === 'page' ? section.marginLeft : 0)
  return left > column - left - frame.wTwips
}

/**
 * `format` with the paragraph's frame: its own w:framePr over its style's. Word gives a
 * paragraph in a table cell no frame of its own (`inCell`).
 */
export function withFrame(
  format: ParaFormat | undefined,
  pPr: XNode | undefined,
  own: {
    styleId?: string
    styles: ReadonlyMap<string, StyleInfo>
    section?: SectionSettings
    inCell?: boolean
  },
): ParaFormat | undefined {
  const framePr = pPr && findChild(pPr, 'w:framePr')
  if (!framePr || format?.dropCap) return format
  const { frame: _, ...rest } = format ?? {}
  if (own.inCell) return format && rest
  const frame = frameOf({ ...styleFrameAttrs(own.styleId, own.styles), ...attrsOf(framePr) })
  if (!frame) return format && rest
  frame.own = attrsOf(framePr)
  if (onRight(frame, own.section)) frame.right = true
  const { section } = own
  if (!frame.wTwips && section && section.columns > 1) {
    const text = section.pageWidth - section.marginLeft - section.marginRight
    const gaps = (section.colSpace ?? 720) * (section.columns - 1)
    frame.maxTwips = Math.round((text - gaps) / section.columns)
  }
  return { ...rest, frame }
}
