// SPDX-License-Identifier: Apache-2.0
// PowerPoint's Set Up Slide Show settings the deck keeps, presProps.xml `p:showPr`:
// - the motion policy (docs/spec/motion.md, 9.27): `never` is PowerPoint's own "Show
//   without animation", `showAnimation="0"`. The slides keep their animations, so the
//   choice can be undone in PowerPoint;
// - Loop until Esc (docs/spec/editors/design-slide-tools.md, Present button and its menu):
//   PowerPoint's "Loop continuously until 'Esc'", `loop="1"`.
import type { OpenedPptx } from '@gladoffice/pptx-engine'

const PRES_RELS = 'ppt/_rels/presentation.xml.rels'
const PRES_PROPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps'
const PRES_PROPS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml'
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const OFF = /\sshowAnimation="(?:0|false)"/
const LOOP = /\sloop="(?:1|true)"/

/** the presProps part, when the deck has one */
function presPropsPath(opened: OpenedPptx): string | null {
  for (const rel of opened.archive.readRels('ppt/presentation.xml').values())
    if (rel.type === PRES_PROPS) return `ppt/${rel.target.replace(/^\/?ppt\//, '')}`
  return null
}

/** the deck's `p:showPr` start tag, or '' */
function showPr(opened: OpenedPptx): string {
  const path = presPropsPath(opened)
  const props = (path && opened.archive.readText(path)) || ''
  return /<p:showPr\b[^>]*>/.exec(props)?.[0] ?? ''
}

/** Does the deck's show play its animations (PowerPoint's "Show without animation" off)? */
export function readShowAnimation(opened: OpenedPptx): boolean {
  return !OFF.test(showPr(opened))
}

/** Does the deck's show loop until Esc? */
export function readShowLoop(opened: OpenedPptx): boolean {
  return LOOP.test(showPr(opened))
}

/** Write whether the show plays its animations; a deck that does needs no presProps part. */
export function writeShowAnimation(opened: OpenedPptx, animate: boolean): void {
  writeShowAttribute(opened, 'showAnimation', animate ? null : '0')
}

/** Write whether the show loops until Esc; a deck that does not needs no presProps part. */
export function writeShowLoop(opened: OpenedPptx, loop: boolean): void {
  writeShowAttribute(opened, 'loop', loop ? '1' : null)
}

/** Set one `p:showPr` attribute (null: the default, the attribute left out). */
function writeShowAttribute(opened: OpenedPptx, name: string, value: string | null): void {
  const { archive } = opened
  const encode = (xml: string) => new TextEncoder().encode(xml)
  const set = value === null ? '' : ` ${name}="${value}"`
  const path = presPropsPath(opened)
  if (!path) {
    if (value === null) return
    archive.entries.set(
      'ppt/presProps.xml',
      encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          `<p:presentationPr ${NS}><p:showPr${set}/></p:presentationPr>`,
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
    const plain = tag.replace(new RegExp(`\\s${name}="[^"]*"`), '')
    next = props.replace(tag, plain.replace(/^<p:showPr/, `<p:showPr${set}`))
  } else if (value === null) return
  else {
    // after htmlPubPr, webPr and prnPr; before clrMru and extLst
    const open = props.replace(
      /<p:presentationPr\b([^>]*?)\/>/,
      '<p:presentationPr$1></p:presentationPr>',
    )
    const before = /<p:(?:clrMru|extLst)\b|<\/p:presentationPr>/.exec(open)
    if (!before) return
    next = `${open.slice(0, before.index)}<p:showPr${set}/>${open.slice(before.index)}`
  }
  if (next !== props) archive.entries.set(path, encode(next))
}
