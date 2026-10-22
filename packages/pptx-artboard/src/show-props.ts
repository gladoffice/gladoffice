// SPDX-License-Identifier: Apache-2.0
// The motion policy in PowerPoint files (docs/spec/motion.md, 9.26): `never` is
// PowerPoint's own "Show without animation", presProps.xml `p:showPr showAnimation="0"`.
// The slides keep their animations, so the choice can be undone in PowerPoint.
import type { OpenedPptx } from '@gladoffice/pptx-engine'

const PRES_RELS = 'ppt/_rels/presentation.xml.rels'
const PRES_PROPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps'
const PRES_PROPS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml'
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const OFF = /\sshowAnimation="(?:0|false)"/

/** the presProps part, when the deck has one */
function presPropsPath(opened: OpenedPptx): string | null {
  for (const rel of opened.archive.readRels('ppt/presentation.xml').values())
    if (rel.type === PRES_PROPS) return `ppt/${rel.target.replace(/^\/?ppt\//, '')}`
  return null
}

/** Does the deck's show play its animations (PowerPoint's "Show without animation" off)? */
export function readShowAnimation(opened: OpenedPptx): boolean {
  const path = presPropsPath(opened)
  const props = (path && opened.archive.readText(path)) || ''
  const tag = /<p:showPr\b[^>]*>/.exec(props)?.[0]
  return !(tag && OFF.test(tag))
}

/** Write whether the show plays its animations; a deck that does needs no presProps part. */
export function writeShowAnimation(opened: OpenedPptx, animate: boolean): void {
  const { archive } = opened
  const encode = (xml: string) => new TextEncoder().encode(xml)
  const path = presPropsPath(opened)
  if (!path) {
    if (animate) return
    archive.entries.set(
      'ppt/presProps.xml',
      encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          `<p:presentationPr ${NS}><p:showPr showAnimation="0"/></p:presentationPr>`,
      ),
    )
    const rels = archive.readText(PRES_RELS) ?? ''
    const ids = [...rels.matchAll(/\bId="rId(\d+)"/g)].map((m) => Number(m[1]))
    archive.entries.set(
      PRES_RELS,
      encode(
        rels.replace(
          '</Relationships>',
          `<Relationship Id="rId${Math.max(0, ...ids) + 1}" Type="${PRES_PROPS}" Target="presProps.xml"/></Relationships>`,
        ),
      ),
    )
    const types = archive.readText('[Content_Types].xml') ?? ''
    if (!types.includes('/ppt/presProps.xml'))
      archive.entries.set(
        '[Content_Types].xml',
        encode(
          types.replace(
            '</Types>',
            `<Override PartName="/ppt/presProps.xml" ContentType="${PRES_PROPS_TYPE}"/></Types>`,
          ),
        ),
      )
    return
  }
  const props = archive.readText(path) ?? ''
  const tag = /<p:showPr\b[^>]*>/.exec(props)?.[0]
  let next: string
  if (tag) {
    const plain = tag.replace(/\sshowAnimation="[^"]*"/, '')
    next = props.replace(
      tag,
      animate ? plain : plain.replace(/^<p:showPr/, '<p:showPr showAnimation="0"'),
    )
  } else if (animate) return
  else {
    // after htmlPubPr, webPr and prnPr; before clrMru and extLst
    const open = props.replace(
      /<p:presentationPr\b([^>]*?)\/>/,
      '<p:presentationPr$1></p:presentationPr>',
    )
    const before = /<p:(?:clrMru|extLst)\b|<\/p:presentationPr>/.exec(open)
    if (!before) return
    next = `${open.slice(0, before.index)}<p:showPr showAnimation="0"/>${open.slice(before.index)}`
  }
  if (next !== props) archive.entries.set(path, encode(next))
}
