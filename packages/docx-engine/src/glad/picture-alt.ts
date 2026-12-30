// SPDX-License-Identifier: Apache-2.0
// Alternative text of a drawing (docs/spec/document-accessibility.md, Part A).
import { decodeEntities } from '../parse-xml-text'
import { escapeXmlAttr } from '../xml-utils'
import { INK_NAME_PREFIX } from '../ink'
import { onPicture } from './picture-runs'

/** The alternative text of a run-level picture; null when its fragment has nowhere to hold one (VML). */
export function runPictureAltOf(xml: string): string | null {
  const docPr = /<wp:docPr\b[^>]*>/.exec(xml)?.[0]
  return docPr ? descrOf(docPr, 'descr') : null
}

function descrOf(tag: string, name: string): string {
  const value = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(tag)
  return decodeEntities(value?.[1] ?? value?.[2] ?? '')
}

export interface DrawingAlt {
  text: string
  /** marked as decoration: a screen reader passes over it */
  decorative?: true
  /** an old VML shape, which has no such mark */
  vml?: true
}

const DOC_PR = /<wp:docPr\b([^>]*?)(?:\/>|>([\s\S]*?)<\/wp:docPr>)/
const VML_SHAPE = /<v:(?:shape|rect|roundrect|oval|line|group|image)\b[^>]*>/
const DECORATIVE_URI = '{C183D7F6-B498-43B3-948B-1728B52AA6E4}'
const DECORATIVE_EXT = new RegExp(`<a:ext\\b[^>]*${DECORATIVE_URI}[^>]*>[\\s\\S]*?</a:ext>`, 'i')
const DECORATIVE =
  `<a:ext xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" uri="${DECORATIVE_URI}">` +
  '<adec:decorative xmlns:adec="http://schemas.microsoft.com/office/drawing/2017/decorative" val="1"/></a:ext>'

/** The first drawing's alternative text; null without a drawing. Ink keeps its strokes there. */
export function drawingAltOf(xml: string): DrawingAlt | null {
  const docPr = DOC_PR.exec(xml)
  if (docPr) {
    if (docPr[1]!.includes(`name="${INK_NAME_PREFIX}`)) return null
    const mark = DECORATIVE_EXT.exec(docPr[2] ?? '')?.[0]
    return {
      text: descrOf(docPr[1]!, 'descr'),
      ...(mark && /\bval="(?:1|true)"/.test(mark) ? { decorative: true } : {}),
    }
  }
  const shape = VML_SHAPE.exec(xml)?.[0]
  return shape ? { text: descrOf(shape, 'alt'), vml: true } : null
}

/** The same of the picture the editor opened, which a hidden drawing may stand before (onPicture). */
export function openedAltOf(xml: string, rId?: string): DrawingAlt | null {
  let alt: DrawingAlt | null = null
  onPicture(xml, rId, (run) => {
    alt = drawingAltOf(run)
    return run
  })
  return alt
}

/** The first drawing with this alternative text or mark, every other byte kept. */
export function withDrawingAlt(xml: string, alt: DrawingAlt): string {
  const value = alt.decorative ? '' : escapeXmlAttr(alt.text)
  const named = (attrs: string, name: string) =>
    attrs.replace(new RegExp(`\\s+${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`), '') +
    (value ? ` ${name}="${value}"` : '')
  if (!DOC_PR.test(xml))
    return xml.replace(VML_SHAPE, (tag) => {
      const end = tag.endsWith('/>') ? '/>' : '>'
      return named(tag.slice(0, -end.length), 'alt') + end
    })
  return xml.replace(DOC_PR, (_whole, attrs: string, inner = '') => {
    let kept = (inner as string)
      .replace(DECORATIVE_EXT, '')
      .replace(/<a:extLst\b[^>]*(?:\/>|>\s*<\/a:extLst>)/, '')
    if (alt.decorative)
      kept = kept.includes('</a:extLst>')
        ? kept.replace('</a:extLst>', () => `${DECORATIVE}</a:extLst>`)
        : `${kept}<a:extLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${DECORATIVE}</a:extLst>`
    const open = `<wp:docPr${named(attrs, 'descr')}`
    return kept.trim() ? `${open}>${kept}</wp:docPr>` : `${open}/>`
  })
}
