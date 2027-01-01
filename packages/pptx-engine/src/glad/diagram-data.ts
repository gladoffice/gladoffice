// SPDX-License-Identifier: Apache-2.0
// A SmartArt's own parts, for an editor that lays the node tree out itself (docs/spec/smartart.md).
import type { ParseContext } from '../parse'

/** the data part (diagrams/dataN.xml), the layout's uniqueId, last segment (`default`,
 * `process1`…), and the data part's pictures (rel id → package path) */
interface DiagramData {
  xml: string
  layoutId?: string
  media?: Record<string, string>
}

declare module '../types' {
  interface PassthroughElement {
    diagramData?: DiagramData
  }
}

/** A diagram's own background and outline (`dgm:bg`, `dgm:whole`), which its drawing part lacks,
 * as a drawing of one rectangle the size of the frame */
export function diagramBackdrop(
  dataXml: string | undefined,
  { cx, cy }: { cx: number; cy: number },
): string | undefined {
  const fill = /<dgm:bg>([\s\S]*?)<\/dgm:bg>/.exec(dataXml ?? '')?.[1] ?? ''
  const line = /<dgm:whole>\s*(<a:ln\b[\s\S]*?<\/a:ln>)/.exec(dataXml ?? '')?.[1] ?? ''
  if (!/Fill>/.test(fill + line)) return undefined
  return (
    '<dsp:drawing><dsp:spTree><dsp:sp><dsp:nvSpPr><dsp:cNvPr id="0" name=""/><dsp:cNvSpPr/></dsp:nvSpPr>' +
    `<dsp:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill}${line}</dsp:spPr></dsp:sp></dsp:spTree></dsp:drawing>`
  )
}

/** `ids`: the frame's dgm:relIds */
export function diagramData(
  ids: Record<string, unknown> | undefined,
  ctx: ParseContext,
): DiagramData | undefined {
  const [dm, lo] = [String(ids?.['@_r:dm']), String(ids?.['@_r:lo'])]
  const xml = ctx.diagramDatas?.get(dm)
  if (!xml) return undefined
  const layoutId = /\buniqueId="([^"]+)"/
    .exec(ctx.diagramLayouts?.get(lo) ?? '')?.[1]
    ?.split('/')
    .pop()
  const media = ctx.diagramDataMediaRels?.get(dm)
  return {
    xml,
    ...(layoutId ? { layoutId } : {}),
    ...(media?.size ? { media: Object.fromEntries(media) } : {}),
  }
}
