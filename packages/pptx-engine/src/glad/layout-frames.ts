// SPDX-License-Identifier: Apache-2.0
import type { PackageArchive } from '../zip'
import { resolveTarget } from '../zip'

const SHAPE = /<p:sp\b[^>]*>[\s\S]*?<\/p:sp>/g
const FRAME = /<a:xfrm\b[^>]*>[\s\S]*?<\/a:xfrm>/
const isTitle = (sp: string) => /<p:ph\b[^>]*\btype="(?:title|ctrTitle)"/.test(sp)

/** A layout part's XML in which a placeholder without a frame has that of its master's title or body */
export function withMasterFrames(archive: PackageArchive, path: string, xml: string): string {
  const rel = [...archive.readRels(path).values()].find((r) => r.type.endsWith('/slideMaster'))
  const master = rel && archive.readText(resolveTarget(path, rel.target))
  if (!master) return xml
  const frames = (master.match(SHAPE) ?? []).flatMap((sp) => {
    const frame = /<p:ph\b[^>]*\btype="(?:title|ctrTitle|body)"/.test(sp) && FRAME.exec(sp)?.[0]
    return frame ? [{ title: isTitle(sp), frame }] : []
  })
  return xml.replace(SHAPE, (sp) => {
    if (!sp.includes('<p:ph') || FRAME.test(sp)) return sp
    const from = frames.find((f) => f.title === isTitle(sp))
    return from
      ? sp.replace(/<p:spPr\s*\/>|<p:spPr([^>]*)>/, (open, attrs?: string) =>
          open.endsWith('/>')
            ? `<p:spPr>${from.frame}</p:spPr>`
            : `<p:spPr${attrs ?? ''}>${from.frame}`,
        )
      : sp
  })
}
