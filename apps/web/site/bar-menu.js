// SPDX-License-Identifier: Apache-2.0
/* global document, wireBarMenu */
// The narrow bar's Menu on a page outside the app (docs/spec/shell.md, Header › Narrow bar):
// its Language submenu takes a copy of the language menu's links, which the page's HTML
// does not repeat, then src/lib/bar-menu.ts wires it as in the app.
;(() => {
  const menu = document.querySelector('.bar-menu')
  if (!menu) return
  const languages = menu.querySelector('[data-bar-languages]')
  if (languages)
    for (const link of document.querySelectorAll('.language-list a')) {
      const item = link.cloneNode(true)
      item.className = 'bar-menu-item'
      item.setAttribute('role', 'menuitemradio')
      item.setAttribute('aria-checked', String(link.getAttribute('aria-current') === 'true'))
      item.tabIndex = -1
      item.dataset.subItem = ''
      languages.append(item)
    }
  wireBarMenu(menu)
})()
