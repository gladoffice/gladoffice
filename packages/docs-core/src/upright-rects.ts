// SPDX-License-Identifier: Apache-2.0
// Vertical text as the pager counts it (docs/spec/docs-vertical-text.md): its lines stand side
// by side, so what is across on the screen is down in the flow.

/** Reads screen rects inside the block `el`: turned where it is vertical text, else as they are. */
export function linesDown(el: HTMLElement): (r: DOMRect) => DOMRect {
  if (!el.classList.contains('doc-vert-block')) return (r) => r
  const box = el.getBoundingClientRect()
  const fromLeft = el.classList.contains('doc-vert-btLr')
  const down = (r: DOMRect) => (fromLeft ? r.left - box.left : box.right - r.right)
  const along = (r: DOMRect) => (fromLeft ? box.top + box.bottom - r.bottom : r.top)
  return (r) => new DOMRect(along(r), box.top + down(r), r.height, r.width)
}

/** The same anywhere under `pm`, less what the vertical blocks above are taller than their room. */
export function flowRects(pm: HTMLElement): (r: DOMRect) => DOMRect {
  const blocks = Array.from(pm.querySelectorAll<HTMLElement>(':scope > .doc-vert-block'), (el) => ({
    box: el.getBoundingClientRect(),
    turn: linesDown(el),
  }))
  if (blocks.length === 0) return (r) => r
  return (r) => {
    const middle = (r.top + r.bottom) / 2
    let [turned, surplus] = [r, 0]
    for (const { box, turn } of blocks)
      if (box.bottom <= middle) surplus += box.height - box.width
      // not at its top: what has no height there, as a section's end, stands before it
      else if (box.top < middle) turned = turn(r)
    return new DOMRect(turned.left, turned.top - surplus, turned.width, turned.height)
  }
}
