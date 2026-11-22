// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/accessibility.md, Names, roles and states: Univer's unnamed controls
import { afterEach, describe, expect, it } from 'vitest'
import { installUniverNames, nameUniverControls } from '../src/chrome/univer-names'

const names = {
  nameBox: 'Name Box',
  definedNames: 'Defined names',
  addSheet: 'Add sheet',
  allSheets: 'All sheets',
  previousSheets: 'Previous sheets',
  nextSheets: 'Next sheets',
  cancel: 'Cancel',
  gridlines: 'Gridlines',
}
afterEach(() => document.body.replaceChildren())

function univer() {
  document.body.innerHTML = `<div id="univer-container">
    <div data-u-comp="defined-name"><input type="text" value="A1"><a type="button" aria-haspopup="dialog" aria-expanded="false"></a></div>
    <div><div class="univer-hidden"><span class="univer-truncate"></span><div><div class="univer-bg-primary-600"></div></div><button type="button"></button></div></div>
    <button class="univer-mr-2" data-u-comp="sheet-bar-append-button"></button>
    <div type="button" data-slot="dropdown-menu-trigger" aria-haspopup="menu" aria-expanded="false"><button data-u-comp="sheet-bar-append-button"></button></div>
    <div class="scroll"><button data-u-comp="sheet-bar-append-button"></button><button data-u-comp="sheet-bar-append-button"></button></div>
    <span><button type="button" data-u-command="sheet.command.toggle-gridlines"></button></span>
  </div>`
}

describe("Univer's unnamed controls", () => {
  it('get names and roles, and the sheet list menu ARIA moves to its button', () => {
    univer()
    nameUniverControls(document, names)
    expect(document.querySelector('input')!.getAttribute('aria-label')).toBe('Name Box')
    const list = document.querySelector('a')!
    expect([list.getAttribute('role'), list.getAttribute('aria-label')]).toEqual([
      'button',
      'Defined names',
    ])
    expect(
      document.querySelector('[data-u-comp="sheet-bar-append-button"]')!.getAttribute('aria-label'),
    ).toBe('Add sheet')
    expect(
      [...document.querySelectorAll('.scroll button')].map((b) => b.getAttribute('aria-label')),
    ).toEqual(['Previous sheets', 'Next sheets'])
    const trigger = document.querySelector('[data-slot="dropdown-menu-trigger"]')!
    const button = trigger.querySelector('button')!
    expect(trigger.hasAttribute('aria-haspopup')).toBe(false)
    expect(trigger.hasAttribute('aria-expanded')).toBe(false)
    expect([
      button.getAttribute('aria-label'),
      button.getAttribute('aria-haspopup'),
      button.getAttribute('aria-expanded'),
    ]).toEqual(['All sheets', 'menu', 'false'])
    expect(document.querySelector('[data-u-command]')!.getAttribute('aria-label')).toBe('Gridlines')
    expect(document.querySelector('.univer-hidden button')!.getAttribute('aria-label')).toBe(
      'Cancel',
    )
  })

  it('names them again when Univer remounts or opens the menu', async () => {
    univer()
    const teardown = installUniverNames(() => names)
    const trigger = document.querySelector('[data-slot="dropdown-menu-trigger"]')!
    trigger.setAttribute('aria-expanded', 'true')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(trigger.querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
    expect(trigger.hasAttribute('aria-expanded')).toBe(false)
    const add = document.createElement('button')
    add.className = 'univer-mr-2'
    add.dataset['uComp'] = 'sheet-bar-append-button'
    document.getElementById('univer-container')!.append(add)
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(add.getAttribute('aria-label')).toBe('Add sheet')
    teardown()
  })
})
