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
  const root = document.currentScript?.closest('[data-html-page]') ?? document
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
  root.addEventListener('click', go, true)
  root.addEventListener('keydown', go, true)
}

/** the link runtime's source, for pages whose markup has a link around links */
export const LINKS_SOURCE = `(${artboardLinks.toString()})();`

/** does a page's markup need it */
export const linksNeeded = (markup: string) => markup.includes('data-href=')

/**
 * Esc closes an open collapsed-nav menu (docs/spec/auto-layout.md, Nav) and gives the focus
 * back to its button; the menu itself needs no script.
 */
export const MENU_SOURCE = `(document.currentScript?.closest('[data-html-page]')||document).addEventListener('keydown',function(e){if(e.key!=='Escape')return;var m=(e.currentTarget).querySelectorAll('details.al-menu[open],details.r-menu[open]');for(var i=0;i<m.length;i++){var d=m[i],f=d.contains(document.activeElement);d.open=false;if(f)d.querySelector('summary').focus()}});`

/** markup with a collapsed-nav menu */
export const menuNeeded = (markup: string) => /class="(al|r)-menu"/.test(markup)
