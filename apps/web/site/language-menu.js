// SPDX-License-Identifier: Apache-2.0
/* global document, window */
// Enhance the native disclosure with Home's hover and keyboard behaviour, and reveal the
// connector page's Copy buttons (the commands stay readable without JavaScript).
;(() => {
  for (const copy of document.querySelectorAll('button[data-copy]')) {
    copy.hidden = false
    const label = copy.textContent
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(copy.dataset.copy).then(
        () => {
          copy.textContent = copy.dataset.copied
          setTimeout(() => (copy.textContent = label), 1500)
        },
        () => {},
      )
    })
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === ' ' && event.target.matches('a[role="button"]')) {
      event.preventDefault()
      event.target.click()
    }
  })
  const menu = document.querySelector('.language-menu')
  const button = menu.querySelector('summary')
  const links = [...menu.querySelectorAll('.language-list a')]
  menu.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(menu.open)))
  let pointer = 'mouse'
  let returning = false
  let closeTimer

  // the links' nav sits beside the disclosure (docs/spec/shell.md)
  const navigation = document.querySelector('.site-navigation')
  const navigationButton = navigation.querySelector('summary')
  const navigationList = document.getElementById('site-navigation-list')
  // the links, then (on a phone) the bar's About and theme switch, whichever are shown
  const navigationLinks = () =>
    [...navigationList.querySelectorAll('a, button')].filter((item) => item.getClientRects().length)
  const inNavigation = (node) => navigation.contains(node) || navigationList.contains(node)
  navigationButton.setAttribute('aria-expanded', 'false')
  navigation.addEventListener('toggle', () => {
    navigationButton.setAttribute('aria-expanded', String(navigation.open))
    if (navigation.open) menu.open = false
  })
  menu.addEventListener('toggle', () => {
    if (menu.open) navigation.open = false
  })
  const navigationKeys = (event) => {
    if (event.key === 'Escape' && navigation.open) {
      event.preventDefault()
      navigation.open = false
      navigationButton.focus()
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    navigation.open = true
    const items = navigationLinks()
    const index = items.indexOf(document.activeElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? items.length - 1
          : index === -1
            ? Math.max(
                0,
                items.findIndex((link) => link.hasAttribute('aria-current')),
              )
            : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    items[next].focus()
  }
  navigation.addEventListener('keydown', navigationKeys)
  navigationList.addEventListener('keydown', navigationKeys)
  for (const part of [navigation, navigationList])
    part.addEventListener('focusout', (event) => {
      if (!inNavigation(event.relatedTarget)) navigation.open = false
    })
  document.addEventListener('pointerdown', (event) => {
    if (!inNavigation(event.target)) navigation.open = false
  })

  // A site link's dropdown, the Knowledge pages' menu (docs/spec/knowledge-site.md, Knowledge
  // menu): CSS opens it on hover and focus; the button toggles it, Escape closes it and returns
  // focus to the button, and the pointer or focus leaving the group clears that.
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

  // A deployed 404 can be served at any depth; local files have a known parent.
  if (window.location.protocol === 'file:') {
    for (const link of document.querySelectorAll('[data-file-href]')) {
      link.setAttribute('href', link.dataset.fileHref)
    }
  }

  function show() {
    window.clearTimeout(closeTimer)
    menu.open = true
  }
  function hide() {
    window.clearTimeout(closeTimer)
    menu.open = false
  }
  menu.addEventListener('pointerenter', (event) => {
    pointer = event.pointerType
    if (pointer === 'mouse') show()
  })
  menu.addEventListener('pointerleave', (event) => {
    if (event.pointerType === 'mouse') closeTimer = window.setTimeout(hide, 250)
  })
  button.addEventListener('click', (event) => {
    // Hover already opened it; touch and keyboard keep the native toggle.
    if (event.detail !== 0 && pointer === 'mouse' && menu.open) event.preventDefault()
  })
  button.addEventListener('focus', () => {
    if (pointer === 'keyboard' && !returning) show()
  })
  menu.addEventListener('focusout', (event) => {
    if (!menu.contains(event.relatedTarget)) hide()
  })
  document.addEventListener('pointerdown', (event) => {
    pointer = event.pointerType
    if (!menu.contains(event.target)) hide()
  })
  document.addEventListener('keydown', () => (pointer = 'keyboard'), true)
  menu.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && menu.open) {
      event.preventDefault()
      hide()
      returning = true
      button.focus()
      returning = false
      return
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    if (!menu.open) {
      show()
      menu.querySelector('[aria-current="true"]').focus()
      return
    }
    const index = links.indexOf(document.activeElement)
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? links.length - 1
          : (index + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length
    links[next].focus()
  })
})()
