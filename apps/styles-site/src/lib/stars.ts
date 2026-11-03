// SPDX-License-Identifier: Apache-2.0
// The stars on the style cards and the style page (docs/spec/styles-site.md, Favourites):
// `<button data-fav="<id>" data-add data-remove hidden>` in the static HTML, shown and kept
// in step with the favourites the app shares (`@gladoffice/ui/style-favourites`) by one
// delegated click handler for the page. Stars the browser draws later are found as they
// arrive.
import {
  onStyleFavourites,
  readStyleFavourites,
  toggledFavourites,
  writeStyleFavourites,
} from '../../../../packages/ui/src/style-favourites'

const STAR = 'button[data-fav]'

/** a star as the list says: pressed or not, named for what a press does */
function paint(button: HTMLButtonElement, list: readonly string[]) {
  const on = list.includes(button.dataset.fav ?? '')
  const label = (on ? button.dataset.remove : button.dataset.add) ?? ''
  button.setAttribute('aria-pressed', String(on))
  button.setAttribute('aria-label', label)
  button.title = label
  button.hidden = false
}

/** start the page's stars; returns the function that stops them */
export function startStars(doc: Document = document): () => void {
  let list = readStyleFavourites()
  const sync = (root: ParentNode) => {
    for (const button of root.querySelectorAll<HTMLButtonElement>(STAR)) paint(button, list)
  }
  const onClick = (event: MouseEvent) => {
    const button = (event.target as Element | null)?.closest?.<HTMLButtonElement>(STAR)
    if (!button?.dataset.fav) return
    event.preventDefault()
    writeStyleFavourites(toggledFavourites(list, button.dataset.fav))
  }
  const stop = onStyleFavourites((ids) => {
    list = ids
    sync(doc)
  })
  const added = new MutationObserver((records) => {
    for (const record of records)
      for (const node of record.addedNodes) {
        if (!(node instanceof Element)) continue
        if (node.matches(STAR)) paint(node as HTMLButtonElement, list)
        sync(node)
      }
  })
  doc.addEventListener('click', onClick)
  added.observe(doc.body, { childList: true, subtree: true })
  sync(doc)
  return () => {
    stop()
    added.disconnect()
    doc.removeEventListener('click', onClick)
  }
}
