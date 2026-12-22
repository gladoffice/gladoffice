// SPDX-License-Identifier: Apache-2.0
/* global document */
// A site link's dropdown, the Help pages' menu (docs/spec/help-site.md, Help
// menu): CSS opens it on hover and focus; the button toggles it, Escape closes it and returns
// focus to the button, and the pointer or focus leaving the group clears that. Only the
// sections' script carries it (config/site-pages.ts, sectionChrome): the static pages'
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
    // Safari focuses no link on a press: focus moving to nothing is no leave (docs/spec/shell.md,
    // Language menu); the press outside below closes it
    group.addEventListener('focusout', (event) => {
      if (event.relatedTarget && !group.contains(event.relatedTarget)) reset()
    })
    group.addEventListener('pointerleave', (event) => {
      if (event.pointerType === 'mouse' && !group.contains(document.activeElement)) reset()
    })
    document.addEventListener('pointerdown', (event) => {
      if (group.contains(event.target)) return
      // a tap on the page's text can leave the focus or the hover in the group (WebKit), and
      // the CSS would keep the menu open: close it as Escape does
      if (group.matches(':hover, :focus-within')) expand(false)
      else reset()
    })
  }
})()
