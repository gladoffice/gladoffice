// SPDX-License-Identifier: Apache-2.0
// SmartArt with one of our layouts: read as its outline, and written as Office's diagram parts
// (docs/spec/smartart.md, Word files).
import type JSZip from 'jszip'
import { pictureBytes, themePalette, type Diagram } from '@gladoffice/diagram-core'
import {
  diagramFromData,
  relIdsXml,
  smartArtPartXmls,
  SMARTART_PARTS,
  type SmartArtPart,
} from '@gladoffice/diagram-core/ooxml'
import { parseLazyMediaUrl } from '../lazy-media'
import { parseRels, resolveRelationshipTargetPath } from '../parse-package'
import { EMU_PER_PX } from '../parse-xml-text'
import type { NewImage, ThemeColors } from '../types'

const IMAGE_REL_TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'

/** a SmartArt outline and the box our layout draws it in */
export interface SizedDiagram {
  diagram: Diagram
  extentPx: { w: number; h: number }
}

/** the outline of the diagram in `xml`, when its layout is one of ours */
export async function diagramOutline(
  xml: string,
  zip: JSZip,
  partOf: (rId: string | undefined) => string | null,
  pictureUrl: (path: string) => Promise<string | null>,
): Promise<Diagram | undefined> {
  const pathOf = (attr: string) => partOf(new RegExp(`r:${attr}="([^"]+)"`).exec(xml)?.[1])
  const part = async (path: string | null) => (path ? zip.file(path)?.async('string') : undefined)
  const dataPath = pathOf('dm')
  const [data, layout] = await Promise.all([part(dataPath), part(pathOf('lo'))])
  const layoutId = layout && /\buniqueId="([^"]+)"/.exec(layout)?.[1]?.split('/').pop()
  if (!data || !dataPath) return undefined
  // node pictures resolve through the data part's own rels
  const pictures = new Map<string, string>()
  const rels = await parseRels(zip, dataPath.replace(/([^/]+)$/, '_rels/$1.rels'))
  for (const [id, rel] of rels) {
    if (rel.targetMode === 'External') continue
    const path = resolveRelationshipTargetPath(dataPath, rel.target)
    const src = path ? await pictureUrl(path) : null
    if (!src) continue
    // a picture the save cannot write again (BMP, WebP…) would be lost by the first edit,
    // so such a diagram stays a drawing (docs/spec/smartart.md, Word files)
    if (!pictureBytes(src) && !parseLazyMediaUrl(src)) return undefined
    pictures.set(id, src)
  }
  return diagramFromData(data, layoutId, (id) => pictures.get(id)) ?? undefined
}

/** the save a diagram is written into */
interface DiagramHost {
  zip: JSZip
  /** a relationship of the main part, by its id */
  relate(type: string, target: string): string
  /** the path of the media part that holds the bytes */
  landMedia(image: { base64: string; mime: NewImage['mime']; sourcePart?: string }): string
  docPrId(): number
  /** the theme's colours after this save */
  themeColors: ThemeColors
}

/** writes diagrams; `parts` collects their files */
export function diagramWriter(host: DiagramHost) {
  const parts: { path: string; xml: string; type?: string }[] = []
  const palette = themePalette(host.themeColors)
  /** lands a diagram's parts and returns what its paragraph's dgm:relIds names */
  const embedDiagram = ({ diagram, extentPx }: SizedDiagram) => {
    const names = Object.keys(SMARTART_PARTS) as SmartArtPart[]
    let n = 1
    const taken = (path: string) =>
      host.zip.file(path) !== null || parts.some((p) => p.path === path)
    while (names.some((part) => taken(`word/diagrams/${part}${n}.xml`))) n++
    const ids = {} as Record<SmartArtPart, string>
    for (const part of names) {
      ids[part] = host.relate(SMARTART_PARTS[part].rel, `diagrams/${part}${n}.xml`)
    }
    // a node picture is a media part named by the data and the drawing part's own rels
    const pictures = new Map<string, string>()
    const rels: string[] = []
    for (const node of diagram.nodes) {
      if (!node.picture) continue
      // a large file's pictures stay in the source file; its part is written back as it is
      const lazy = parseLazyMediaUrl(node.picture)
      const bytes = lazy
        ? { base64: '', mime: 'image/png' as const, sourcePart: lazy.partPath }
        : pictureBytes(node.picture)
      if (!bytes || (lazy && !host.zip.file(lazy.partPath))) continue
      const rId = `rId${pictures.size + 1}`
      pictures.set(node.id, rId)
      const target = host.landMedia(bytes).replace(/^word\//, '../')
      rels.push(`<Relationship Id="${rId}" Type="${IMAGE_REL_TYPE}" Target="${target}"/>`)
    }
    const { w, h } = extentPx
    const xmls = smartArtPartXmls(diagram, n, w, h, ids.drawing, pictures, palette)
    if (rels.length) {
      const relsXml =
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`
      for (const part of ['data', 'drawing'])
        parts.push({ path: `word/diagrams/_rels/${part}${n}.xml.rels`, xml: relsXml })
    }
    for (const part of names)
      parts.push({
        path: `word/diagrams/${part}${n}.xml`,
        xml: xmls[part],
        type: SMARTART_PARTS[part].type,
      })
    return { dm: ids.data, lo: ids.layout, qs: ids.quickStyle, cs: ids.colors }
  }
  const newDiagramXml = (sized: SizedDiagram): string => {
    const refs = embedDiagram(sized)
    const { w, h } = sized.extentPx
    const id = host.docPrId()
    return (
      '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0">' +
      `<wp:extent cx="${Math.max(1, Math.round(w * EMU_PER_PX))}" cy="${Math.max(1, Math.round(h * EMU_PER_PX))}"/>` +
      `<wp:docPr id="${id}" name="Diagram ${id}"/>` +
      '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      relIdsXml(refs) +
      '</a:graphic></wp:inline></w:drawing></w:r></w:p>'
    )
  }
  /** the paragraph keeps all it holds; only its diagram's part references move */
  const retargetDiagram = (xml: string, sized: SizedDiagram): string => {
    const refs = embedDiagram(sized)
    return xml.replace(/<(?:\w+:)?relIds\b[^>]*>/, (tag) =>
      tag.replace(
        /\b(\w+:)(dm|lo|qs|cs)="[^"]*"/g,
        (_, prefix: string, name: keyof typeof refs) => `${prefix}${name}="${refs[name]}"`,
      ),
    )
  }
  return { parts, newDiagramXml, retargetDiagram }
}
