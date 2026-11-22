// SPDX-License-Identifier: Apache-2.0
/**
 * Names for the controls of Univer's own UI that Univer leaves unnamed (axe scan of
 * 2026-11-22; docs/spec/accessibility.md, Names, roles and states): the Name Box, its defined
 * names list, the sheet bar's Add sheet and sheet list buttons, the progress bar's Cancel and
 * the gridlines toggle. Univer's DOM can remount with the workbench, so the names are set on
 * every mutation, in the interface language (`t`). Returns the teardown.
 */
export interface UniverNames {
  nameBox: string
  definedNames: string
  addSheet: string
  allSheets: string
  previousSheets: string
  nextSheets: string
  cancel: string
  gridlines: string
}

const set = (el: Element | null | undefined, name: string, value: string): void => {
  if (el && el.getAttribute(name) !== value) el.setAttribute(name, value)
}

/** names the controls inside `root` once */
export function nameUniverControls(root: ParentNode, names: UniverNames): void {
  const nameBox = root.querySelector('[data-u-comp="defined-name"]')
  set(nameBox?.querySelector('input'), 'aria-label', names.nameBox)
  // the defined names list opens from an <a> without a link: a button, by its role
  const list = nameBox?.querySelector('a[aria-haspopup]')
  set(list, 'role', 'button')
  set(list, 'aria-label', names.definedNames)
  // Univer's sheet bar buttons all carry data-u-comp="sheet-bar-append-button": Add sheet
  // (univer-mr-2), the sheet list's (inside its menu trigger) and the tab strip's scroll arrows
  // (two, back then forward); each gets its own name, so none is named twice
  const bar = [...root.querySelectorAll('[data-u-comp="sheet-bar-append-button"]')]
  const scroll: Element[] = []
  for (const button of bar) {
    if (button.closest('[data-slot="dropdown-menu-trigger"]')) continue
    if (button.classList.contains('univer-mr-2')) set(button, 'aria-label', names.addSheet)
    else scroll.push(button)
  }
  if (scroll.length === 2) {
    set(scroll[0], 'aria-label', names.previousSheets)
    set(scroll[1], 'aria-label', names.nextSheets)
  }
  // the sheet list's trigger is a <div> carrying the menu's ARIA around its button: the
  // button says it opens the menu, the <div> holds nothing a screen reader reads
  for (const trigger of root.querySelectorAll('div[data-slot="dropdown-menu-trigger"]')) {
    const button = trigger.querySelector('button')
    if (!button) continue
    set(button, 'aria-label', names.allSheets)
    set(button, 'aria-haspopup', 'menu')
    const expanded = trigger.getAttribute('aria-expanded')
    if (expanded !== null) set(button, 'aria-expanded', expanded)
    for (const attribute of ['aria-haspopup', 'aria-expanded'])
      if (trigger.hasAttribute(attribute)) trigger.removeAttribute(attribute)
  }
  for (const toggle of root.querySelectorAll(
    'button[data-u-command="sheet.command.toggle-gridlines"]',
  ))
    set(toggle, 'aria-label', names.gridlines)
  // the progress bar's close button (an icon), right after the bar's track
  for (const fill of root.querySelectorAll('.univer-bg-primary-600')) {
    const next = fill.parentElement?.nextElementSibling
    if (next?.tagName === 'BUTTON' && next.parentElement?.querySelector('.univer-truncate'))
      set(next, 'aria-label', names.cancel)
  }
}

export function installUniverNames(names: () => UniverNames): () => void {
  const container = document.getElementById('univer-container')
  if (!container) return () => {}
  const options: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['aria-expanded'],
  }
  let frame = 0
  // its own changes never wake it: it stops watching while it names, and Univer's bursts of
  // changes are named once a frame
  const observer = new MutationObserver(() => {
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      apply()
    })
  })
  const apply = (): void => {
    observer.disconnect()
    nameUniverControls(container, names())
    observer.observe(container, options)
  }
  apply()
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
  }
}
