// SPDX-License-Identifier: Apache-2.0
/* global document */
// A site link's dropdown, the Knowledge pages' menu (docs/spec/knowledge-site.md, Knowledge
// menu): CSS opens it on hover and focus; the button toggles it, Escape closes it and returns
// focus to the button, and the pointer or focus leaving the group clears that. Only the
// Knowledge pages' script carries it (config/site-pages.ts, knowledgeChrome): the static pages'
// inline script keeps the hash their CSP names.
;(() => {
  for (const group of document.querySelectorAll('.site-nav-group')) {
    const more = group.querySelector('.site-nav-more')
    const expand = (open) => {
      more.setAttribute('aria-expanded', String(open))
      group.toggleAttribute('data-closed', !open)
    }
    const reset = () => {
      more.setAttribute('aria-expanded', 'false')
      group.removeAttribute('data-closed')
    }
    more.addEventListener('click', () => expand(more.getAttribute('aria-expanded') !== 'true'))
    group.addEventListener('keydown', (event) => {
      // the phone menu lists the pages and has no button: its own Escape applies
      if (event.key !== 'Escape' || !more.getClientRects().length) return
      event.preventDefault()
      event.stopPropagation()
      expand(false)
      more.focus()
    })
    group.addEventListener('focusout', (event) => {
      if (!group.contains(event.relatedTarget)) reset()
    })
    group.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && !group.contains(document.activeElement)) reset()
    })
    document.addEventListener('pointerdown', (event) => {
      if (!group.contains(event.target)) reset()
    })
  }
})()
