// SPDX-License-Identifier: Apache-2.0
// Ruler guides in PowerPoint files (docs/spec/editors.md, Slides rail and views):
// viewProps.xml `p:guideLst`, else presentation.xml `p15:sldGuideLst`. A guide's `pos`
// counts 1/8 points: 576 an inch, 4 a page px.
import type { Guide } from '@gladoffice/artboard/model'
import type { OpenedPptx } from '@gladoffice/pptx-engine'

const UNITS_PER_PX = 4
const VIEW_PROPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps'
const VIEW_PROPS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml'

/** the viewProps part, when the deck has one */
function viewPropsPath(opened: OpenedPptx): string | null {
  for (const rel of opened.archive.readRels('ppt/presentation.xml').values())
    if (rel.type === VIEW_PROPS) return `ppt/${rel.target.replace(/^\/?ppt\//, '')}`
  return null
}

function parse(list: string, tag: string): Guide[] {
  return [...list.matchAll(new RegExp(`<${tag}\\b([^>]*?)/?>`, 'g'))].map((m) => ({
    orient: /\borient="horz"/.test(m[1]!) ? 'h' : 'v',
    pos: Number(/\bpos="(-?\d+)"/.exec(m[1]!)?.[1] ?? 0) / UNITS_PER_PX,
  }))
}

/** The deck's guides in page px, or undefined when it has none. */
export function readGuides(opened: OpenedPptx): Guide[] | undefined {
  const path = viewPropsPath(opened)
  const view = (path && opened.archive.readText(path)) || ''
  const slideView = /<p:slideViewPr>([\s\S]*?)<\/p:slideViewPr>/.exec(view)?.[1] ?? ''
  const list = /<p:guideLst>([\s\S]*?)<\/p:guideLst>/.exec(slideView)?.[1]
  let guides = list ? parse(list, 'p:guide') : []
  if (!guides.length) {
    const pres = opened.archive.readText('ppt/presentation.xml') ?? ''
    const ext = /<p15:sldGuideLst\b[^>]*>([\s\S]*?)<\/p15:sldGuideLst>/.exec(pres)?.[1]
    guides = ext ? parse(ext, 'p15:guide') : []
  }
  return guides.length ? guides : undefined
}

const guideList = (guides: Guide[]) =>
  `<p:guideLst>${guides
    .map(
      (g) =>
        `<p:guide${g.orient === 'h' ? ' orient="horz"' : ''} pos="${Math.round(g.pos * UNITS_PER_PX)}"/>`,
    )
    .join('')}</p:guideLst>`

const C_VIEW =
  '<p:cViewPr><p:scale><a:sx n="100" d="100"/><a:sy n="100" d="100"/></p:scale><p:origin x="0" y="0"/></p:cViewPr>'

/** Write the guides into viewProps.xml (made when the deck has none). */
export function writeGuides(opened: OpenedPptx, guides: Guide[] | undefined): void {
  const { archive } = opened
  const encode = (xml: string) => new TextEncoder().encode(xml)
  const list = guideList(guides ?? [])
  let path = viewPropsPath(opened)
  if (!path) {
    path = 'ppt/viewProps.xml'
    archive.entries.set(
      path,
      encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          '<p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
          `<p:slideViewPr><p:cSldViewPr>${C_VIEW}${list}</p:cSldViewPr></p:slideViewPr>` +
          '<p:gridSpacing cx="76200" cy="76200"/></p:viewPr>',
      ),
    )
    const relsPath = 'ppt/_rels/presentation.xml.rels'
    const rels = archive.readText(relsPath) ?? ''
    const ids = [...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => Number(m[1]))
    archive.entries.set(
      relsPath,
      encode(
        rels.replace(
          '</Relationships>',
          `<Relationship Id="rId${Math.max(0, ...ids) + 1}" Type="${VIEW_PROPS}" Target="viewProps.xml"/></Relationships>`,
        ),
      ),
    )
    const types = archive.readText('[Content_Types].xml') ?? ''
    if (!types.includes('/ppt/viewProps.xml'))
      archive.entries.set(
        '[Content_Types].xml',
        encode(
          types.replace(
            '</Types>',
            `<Override PartName="/ppt/viewProps.xml" ContentType="${VIEW_PROPS_TYPE}"/></Types>`,
          ),
        ),
      )
    return
  }
  const view = archive.readText(path) ?? ''
  let next: string
  const slideView = /<p:slideViewPr>[\s\S]*?<\/p:slideViewPr>/.exec(view)?.[0]
  if (slideView) {
    const inner = slideView.replace(/<p:guideLst\/>|<p:guideLst>[\s\S]*?<\/p:guideLst>/, '')
    next = view.replace(slideView, inner.replace('</p:cSldViewPr>', `${list}</p:cSldViewPr>`))
  } else {
    const block = `<p:slideViewPr><p:cSldViewPr>${C_VIEW}${list}</p:cSldViewPr></p:slideViewPr>`
    next = /<\/p:normalViewPr>/.test(view)
      ? view.replace('</p:normalViewPr>', `</p:normalViewPr>${block}`)
      : view.replace(/(<p:viewPr\b[^>]*>)/, `$1${block}`)
  }
  archive.entries.set(path, encode(next))
}
