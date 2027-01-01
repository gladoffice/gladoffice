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
  // the links that are shown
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
  // Safari focuses no link on a press: focus moving to nothing must not close a menu before
  // the click lands (docs/spec/shell.md, Language menu); a press outside closes it
  const leftFor = (event, inside) => event.relatedTarget && !inside(event.relatedTarget)
  for (const part of [navigation, navigationList])
    part.addEventListener('focusout', (event) => {
      if (leftFor(event, inNavigation)) navigation.open = false
    })
  document.addEventListener('pointerdown', (event) => {
    if (!inNavigation(event.target)) navigation.open = false
  })

  // A deployed 404 can be served at any depth; local files have a known parent.
  // The language links name the files; the site's host would redirect those.
  const own = window.location.protocol === 'file:' ? 'file' : 'web'
  for (const link of document.querySelectorAll(`[data-${own}-href]`)) {
    link.setAttribute('href', link.getAttribute(`data-${own}-href`))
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
    if (leftFor(event, (node) => menu.contains(node))) hide()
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
