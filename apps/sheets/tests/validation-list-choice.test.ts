// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet.md, A dropdown list beside the open cell editor: a choice of a
// cell's list sets the value (patches/@univerjs%2Fsheets-ui), over Univer's own list.
import { createElement, type ComponentType } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { Injector, LocaleService } from '@univerjs/core'
import { SheetPermissionCheckController } from '@univerjs/sheets'
import { SheetCellDropdownManagerService } from '@univerjs/sheets-ui'
import { RediContext } from '@univerjs/ui'

type Service = ConstructorParameters<typeof SheetCellDropdownManagerService>

/** What a click on `choice` gives a cell that holds `value`. */
function choose(choice: string, value: string, multiple = false): string[] | undefined {
  const components = new Map<string, ComponentType<{ popup: object }>>()
  const register = (key: string, component: ComponentType<{ popup: object }>) => {
    components.set(key, component)
    return { dispose() {} }
  }
  new SheetCellDropdownManagerService(...([{}, {}, {}, { register }] as unknown as Service))
  const injector = new Injector([
    [LocaleService, { useValue: { t: (key: string) => key } as unknown as LocaleService }],
    [
      SheetPermissionCheckController,
      { useValue: { permissionCheckWithRanges: () => true } as never },
    ],
  ])
  let chosen: string[] | undefined
  const extraProps = {
    location: { worksheet: {}, row: 0, col: 0, unitId: 'book', subUnitId: 'sheet' },
    options: ['Gift', 'Food'].map((text) => ({ label: text, value: text, color: '#ECECEC' })),
    defaultValue: value,
    multiple,
    hideFn() {},
    onChange: (next: string[]) => void (chosen = next),
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  flushSync(() =>
    root.render(
      createElement(
        RediContext.Provider,
        { value: { injector } },
        createElement(components.get('sheets.dropdown.list')!, { popup: { extraProps } }),
      ),
    ),
  )
  document.body.append(host)
  const rows = [...host.querySelectorAll<HTMLElement>('div.univer-cursor-pointer')]
  rows.find((row) => row.textContent === choice)!.click()
  root.unmount()
  host.remove()
  return chosen
}

it("choosing the value a cell's list already gave it keeps it, as in Excel", () => {
  expect(choose('Gift', 'Gift')).toEqual(['Gift'])
  expect(choose('Food', 'Gift')).toEqual(['Food'])
})

it('a list of several choices still takes one away', () => {
  expect(choose('Gift', 'Gift,Food', true)).toEqual(['Food'])
  expect(choose('Food', 'Gift', true)).toEqual(['Gift', 'Food'])
})
