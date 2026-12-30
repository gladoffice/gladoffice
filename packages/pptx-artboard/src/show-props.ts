// SPDX-License-Identifier: Apache-2.0
// PowerPoint's Set Up Slide Show settings the deck keeps, presProps.xml `p:showPr`:
// - the motion policy (docs/spec/motion.md, 9.27): `never` is PowerPoint's own "Show
//   without animation", `showAnimation="0"`. The slides keep their animations, so the
//   choice can be undone in PowerPoint;
// - Loop until Esc (docs/spec/editors/design-slide-tools.md, Present button and its menu):
//   PowerPoint's "Loop continuously until 'Esc'", `loop="1"`.
// The part is edited as an XML tree (@gladoffice/ooxml-repair/xml): attributes in either
// quote style, `p:showPr` only as a direct child of `p:presentationPr`, and a part no edit
// touches keeps its bytes.
import type { OpenedPptx } from '@gladoffice/pptx-engine'
import {
  attr,
  child,
  insertChild,
  make,
  parse,
  removeAttr,
  serialize,
  setAttr,
  type El,
} from '@gladoffice/ooxml-repair/xml'

const PRES_RELS = 'ppt/_rels/presentation.xml.rels'
const PRES_PROPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps'
const PRES_PROPS_STRICT = 'http://purl.oclc.org/ooxml/officeDocument/relationships/presProps'
const PRES_PROPS_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presProps+xml'
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'
const PML = 'http://schemas.openxmlformats.org/presentationml/2006/main'
/** the children `p:showPr` comes before (after htmlPubPr, webPr and prnPr) */
const AFTER_SHOW = new Set(['p:clrMru', 'p:extLst'])

/** the presProps part, when the deck has one */
function presPropsPath(opened: OpenedPptx): string | null {
  for (const rel of opened.archive.readRels('ppt/presentation.xml').values())
    if (rel.type === PRES_PROPS || rel.type === PRES_PROPS_STRICT)
      // relative to ppt/ (`presProps.xml`, `./presProps.xml`) or absolute (`/ppt/…`)
      return new URL(rel.target, 'http://package/ppt/').pathname.slice(1)
  return null
}

/** the part's tree, when it is a well-formed transitional `p:presentationPr` (a Strict
 * OOXML part keeps its own prefix: a transitional `p:showPr` would be unknown there) */
function presTree(xml: string): { head: string; root: El; tail: string } | null {
  const tree = parse(xml)
  if (tree?.root.name !== 'p:presentationPr') return null
  const prefix = /^<(?:([\w.-]+):)?/.exec(tree.root.open)?.[1] ?? ''
  if (tree.root.scope.get(prefix) !== PML) return null
  return { ...tree, tail: xml.slice(tree.root.e) }
}

/** an attribute of the deck's `p:showPr`, when it has one */
function showAttribute(opened: OpenedPptx, name: string): string | undefined {
  const path = presPropsPath(opened)
  const tree = presTree((path && opened.archive.readText(path)) || '')
  const show = tree && child(tree.root, 'p:showPr')
  return show ? attr(show, name) : undefined
}

/** Does the deck's show play its animations (PowerPoint's "Show without animation" off)? */
export function readShowAnimation(opened: OpenedPptx): boolean {
  const value = showAttribute(opened, 'showAnimation')
  return value !== '0' && value !== 'false'
}

/** Does the deck's show loop until Esc? */
export function readShowLoop(opened: OpenedPptx): boolean {
  const value = showAttribute(opened, 'loop')
  return value === '1' || value === 'true'
}

/** Write whether the show plays its animations; a deck that does needs no presProps part.
 * False: the part could not take it (see writeShowAttribute). */
export function writeShowAnimation(opened: OpenedPptx, animate: boolean): boolean {
  return writeShowAttribute(opened, 'showAnimation', animate ? null : '0')
}

/** Write whether the show loops until Esc; a deck that does not needs no presProps part.
 * False: the part could not take it (see writeShowAttribute). */
export function writeShowLoop(opened: OpenedPptx, loop: boolean): boolean {
  return writeShowAttribute(opened, 'loop', loop ? '1' : null)
}

/** Set one `p:showPr` attribute (null: the default, the attribute left out); false when the
 * deck's part cannot be edited (Strict OOXML, not well formed, not UTF-8) and keeps its bytes. */
function writeShowAttribute(opened: OpenedPptx, name: string, value: string | null): boolean {
  const { archive } = opened
  const encode = (xml: string) => new TextEncoder().encode(xml)
  const path = presPropsPath(opened)
  const text = path ? archive.readText(path) : null
  // no part, or a relationship to a part that is missing: a new part where it points
  if (text == null) {
    if (value === null) return true
    const at = path ?? 'ppt/presProps.xml'
    archive.entries.set(
      at,
      encode(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
          `<p:presentationPr ${NS}><p:showPr ${name}="${value}"/></p:presentationPr>`,
      ),
    )
    if (!path) {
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
    }
    const types = archive.readText('[Content_Types].xml') ?? ''
    if (!types.includes(`"/${at}"`) && !types.includes(`'/${at}'`))
      archive.entries.set(
        '[Content_Types].xml',
        encode(
          types.replace(
            '</Types>',
            `<Override PartName="/${at}" ContentType="${PRES_PROPS_TYPE}"/></Types>`,
          ),
        ),
      )
    return true
  }
  // a part this cannot edit (not well formed, Strict OOXML) is left as it is
  const tree = presTree(text)
  if (!tree) return false
  const { root } = tree
  let show = child(root, 'p:showPr')
  if (!show) {
    if (value === null) return true
    show = make(root, '<p:showPr/>')
    const before = root.kids.findIndex((k) => typeof k !== 'string' && AFTER_SHOW.has(k.name))
    insertChild(root, show, before < 0 ? root.kids.length : before)
  }
  if (value === null) removeAttr(show, name)
  else setAttr(show, name, value)
  // (a text read means a path)
  if (root.dirty) archive.entries.set(path!, encode(tree.head + serialize(root) + tree.tail))
  return true
}
