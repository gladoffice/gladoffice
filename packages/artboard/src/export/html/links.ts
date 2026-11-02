// SPDX-License-Identifier: Apache-2.0
// Links around links in exported pages (docs/spec/motion.md, 9.21): a linked element that
// holds another link cannot be an anchor (nested anchors fall apart), so it is a
// `role="link"` with `data-href`. This follows it on a click outside the inner links, or on
// Enter, through a real anchor's click, so the page's own link handling (slides, in-page
// links, Present's frame) sees an ordinary link.

/**
 * Self-contained on purpose: it is serialized with toString() into exported HTML. It
 * listens in the capture phase and stops the event, so a deck does not also turn the slide.
 */
function artboardLinks(): void {
  const go = (e: Event) => {
    const t = e.target as HTMLElement | null
    const own = t && t.closest ? t.closest('[data-href]') : null
    if (!own || t!.closest('a,video,audio,button')) return
    if (e.type === 'keydown' && (e as KeyboardEvent).key !== 'Enter') return
    e.preventDefault()
    e.stopPropagation()
    const a = document.createElement('a')
    a.href = own.getAttribute('data-href')!
    if (own.hasAttribute('data-blank')) {
      a.target = '_blank'
      a.rel = 'noopener noreferrer'
    }
    a.style.display = 'none'
    own.appendChild(a)
    a.click()
    a.remove()
  }
  document.addEventListener('click', go, true)
  document.addEventListener('keydown', go, true)
}

/** the link runtime's source, for pages whose markup has a link around links */
export const LINKS_SOURCE = `(${artboardLinks.toString()})();`

/** does a page's markup need it */
export const linksNeeded = (markup: string) => markup.includes('data-href=')
