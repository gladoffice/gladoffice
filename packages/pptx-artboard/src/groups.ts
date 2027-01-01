// SPDX-License-Identifier: Apache-2.0
// Groups of the document as PowerPoint's (docs/spec/pptx-mapping.md, Groups).
import { effectsOf, type CanvasElement, type GroupElement } from '@gladoffice/artboard/model'
import { elementSpid, type OpenedPptx } from '@gladoffice/pptx-engine'
import { withAlt } from './alt-text'
import { outlineOf, withOutlineTag } from './diagram-outline'
import type { Written } from './export'
import { offset } from './export-paint'
import { groupWritten, renamed, reparseGrouped } from './export-shapes'
import { setHidden } from './hidden'

/** Whether PowerPoint can hold a group with all that is on it and in it; any other is written as
 * loose shapes (`flatten`). */
export const isRealGroup = (el: CanvasElement): el is GroupElement =>
  el.type === 'group' &&
  el.opacity === 1 &&
  !el.link &&
  el.children.every(
    (c) =>
      !effectsOf(c).length &&
      !c.name?.startsWith('!!') &&
      (isRealGroup(c) ||
        ['shape', 'image', 'chart'].includes(c.type) ||
        // a connector is read as glued only to what is beside it
        (c.type === 'line' &&
          [c.connector?.start, c.connector?.end].every(
            (end) => !end || el.children.some((s) => s.id === end.id),
          )) ||
        (c.type === 'text' && !c.placeholder && !c.footer)),
  )

/** What a real group is written from: its leaves where they are before any group turns, and its
 * groups, inner ones first. */
export function unpacked(group: GroupElement): { leaves: CanvasElement[]; groups: GroupElement[] } {
  const parts = group.children.map((child) => {
    const c = { ...child, x: group.x + child.x, y: group.y + child.y }
    return c.type === 'group' ? unpacked(c) : { leaves: [c], groups: [] }
  })
  return {
    leaves: parts.flatMap((p) => p.leaves),
    groups: [...parts.flatMap((p) => p.groups), group],
  }
}

/** Makes `groups` of the leaves `written`, and adds each to it before what is in it. `glue`: glues
 * connectors to the groups made so far, while a connector is a shape of the slide. */
export function writeGroups(
  opened: OpenedPptx,
  index: number,
  groups: GroupElement[],
  written: Written,
  glue: () => void,
): void {
  const slide = opened.deck.slides[index]!
  for (const g of groups) {
    const members = g.children.flatMap((c) => written.filter((w) => w.el.id === c.id))
    const ids = new Map(slide.elements.map((e) => [elementSpid(e), e.id]))
    const outline = outlineOf(slide, g, new Map(members.map((m) => [m.el.id, m.spid])))
    const made = groupWritten(
      opened,
      index,
      members.map((m) => ids.get(m.spid)!),
      offset(g),
    )
    if (!made) continue
    const spid = elementSpid(made)!
    let xml = withAlt(made.anchor.originalXml, g)
    if (g.name) xml = renamed(xml, g.name)
    if (g.rotation)
      xml = xml.replace('<a:xfrm>', () => `<a:xfrm rot="${Math.round(g.rotation! * 60000)}">`)
    made.anchor.originalXml = outline ? withOutlineTag(opened, slide, xml, outline) : xml
    if (g.hidden) setHidden(slide, new Map([[spid, true]]))
    written.splice(written.indexOf(members[0]!), 0, {
      ...{ spid, el: g, top: members[0]!.top },
      ...(outline ? { outline: true } : {}),
    })
    for (const m of members) m.inGroup = true
    glue()
  }
  reparseGrouped(opened, index)
}
