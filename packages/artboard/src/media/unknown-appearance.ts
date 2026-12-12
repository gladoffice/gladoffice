// SPDX-License-Identifier: Apache-2.0
import type {
  ArtboardDocument,
  CanvasElement,
  CodeElement,
  ElementBase,
  GroupElement,
  ImageElement,
  Page,
} from '../types'
import type { UnknownElement } from '../types-unknown'
import { createImage, createShape, createText } from '../utils/factory'

/** a transparent 1 × 1 PNG */
const CLEAR_PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='

/** One drawable object with the original id and transform. Group opacity applies once. */
export function unknownAppearance(
  el: UnknownElement,
  label: string,
  editing = false,
): ImageElement | GroupElement {
  const {
    original: _raw,
    originalType: _type,
    media: _media,
    initial: _initial,
    poster,
    type: _kind,
    ...box
  } = el
  return standIn(box, poster, label, editing)
}

/**
 * A code element where its code does not run (docs/spec/code-layer.md, 5): its poster, or
 * the neutral box labelled `label`.
 */
export function codeAppearance(
  el: CodeElement,
  label: string,
  editing = false,
): ImageElement | GroupElement {
  const {
    src: _src,
    runtime: _runtime,
    params: _params,
    seek: _seek,
    posterTime: _at,
    posterOf: _of,
    poster,
    type: _kind,
    ...box
  } = el
  return standIn(box, poster, label, editing)
}

function standIn(
  el: Omit<ElementBase, 'poster'>,
  poster: string | undefined,
  label: string,
  editing: boolean,
): ImageElement | GroupElement {
  if (poster) return createImage({ ...el, src: poster, stretch: { l: 0, t: 0, r: 0, b: 0 } })
  const bounds = { x: 0, y: 0, width: el.width, height: el.height }
  return {
    ...el,
    type: 'group',
    children: [
      createShape({
        ...bounds,
        id: el.id + '/box',
        fill: editing ? 'var(--surface-subtle)' : '#eeeeee',
        stroke: editing ? 'var(--border-strong)' : '#999999',
        strokeWidth: 1,
      }),
      createText({
        ...bounds,
        id: el.id + '/label',
        text: label,
        color: editing ? 'var(--text-secondary)' : '#444444',
        align: 'center',
        verticalAlign: 'middle',
        autoHeight: false,
        fontSize: Math.max(1, Math.min(16, el.height / 2, el.width / (label.length * 0.6))),
      }),
    ],
  }
}

/** Model-based exports walk the same appearance as the DOM renderer, including in masters. */
export function drawableDocument(
  doc: ArtboardDocument,
  label: string,
  codeLabel = label,
  running: ReadonlySet<string> = new Set(),
): ArtboardDocument {
  const draw = (el: CanvasElement): CanvasElement => {
    if (el.type === 'unknown') return unknownAppearance(el, label)
    // a code element's frames are drawn by the exports that run code (code-layer.md, 7); one
    // that runs is a picture for them to draw in, see-through until its first frame
    if (el.type === 'code')
      return codeAppearance(
        running.has(el.id) ? { ...el, poster: el.poster ?? CLEAR_PIXEL } : el,
        codeLabel,
      )
    if (el.type !== 'group') return el
    const children = el.children.map(draw)
    return children.some((child, i) => child !== el.children[i]) ? { ...el, children } : el
  }
  const page = (p: Page): Page => {
    const elements = p.elements.map(draw)
    return elements.some((el, i) => el !== p.elements[i]) ? { ...p, elements } : p
  }
  return {
    ...doc,
    pages: doc.pages.map(page),
    ...(doc.masters && { masters: doc.masters.map((m) => ({ ...m, page: page(m.page) })) }),
  }
}
