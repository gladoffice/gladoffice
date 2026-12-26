// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Data Validation panel's date fields (docs/spec/sheets-agent.md, Data validation), with
// the components Univer's own controller registers.
import { act, createElement, useState, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { ICommandService, type Ctor, type Dependency, type ICommand } from '@univerjs/core'
import { DataValidatorRegistryService } from '@univerjs/data-validation'
import { UniverSheetsDataValidationUIPlugin } from '@univerjs/preset-sheets-data-validation'
import { ComponentManager, RediContext } from '@univerjs/ui'
import { installValidationDates } from '../src/renderer/validation-dates'
import { parityWorkbook } from './parity-workbook'

// the panel's package draws its icons as it loads
vi.hoisted(() => (globalThis.Path2D ??= class {} as never))

const OPEN = 'data-validation.operation.open-validation-panel'
interface Limits {
  formula1?: string
  formula2?: string
}

const ends: (() => void)[] = []
afterEach(() => {
  for (const end of ends.splice(0).reverse()) end()
})

async function panel(date1904: boolean, limits: Limits) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  ends.push(() => vi.unstubAllGlobals())
  const { runtime, dispose } = parityWorkbook({}, true, { validation: true })
  ends.push(dispose)
  const injector = runtime.univer.__getInjector()
  injector.add([ComponentManager])
  // the plugin's last part is the controller that registers the panel's fields
  const parts: Dependency[] = []
  UniverSheetsDataValidationUIPlugin.prototype.onStarting.call({
    _injector: { add: (part: Dependency) => parts.push(part) },
    _commandService: { registerCommand() {} },
  } as never)
  injector.createInstance(parts.at(-1)![0] as unknown as Ctor<unknown>)
  installValidationDates(runtime, () => date1904)
  const commands = injector.get(ICommandService)
  commands.registerCommand({ id: OPEN, type: 1, handler: () => true } as ICommand)
  commands.syncExecuteCommand(OPEN, {})

  const validator = injector.get(DataValidatorRegistryService).getValidatorItem('date')!
  const Field = injector.get(ComponentManager).get(validator.formulaInput!) as
    ComponentType<Record<string, unknown>> | undefined
  expect(Field).toBeDefined()
  let rule = limits
  function Detail() {
    const [value, setValue] = useState(limits)
    const onChange = (next: Limits) => setValue((rule = { ...value, ...next }))
    return createElement(Field!, { isTwoFormula: true, value, onChange })
  }
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  act(() =>
    root.render(
      createElement(RediContext.Provider, { value: { injector } }, createElement(Detail)),
    ),
  )
  ends.push(() => (act(() => root.unmount()), host.remove()))
  const inputs = () => [...host.querySelectorAll('input')]
  return {
    shown: () => inputs().map((input) => input.value),
    type(index: number, text: string) {
      const input = inputs()[index]!
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      act(() => {
        set.call(input, text)
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
    },
    rule: () => rule,
    name: () =>
      validator.generateRuleName({ type: 'date', operator: 'between', ...limits } as never),
  }
}

it("the panel of a 1904-dated workbook shows a stored rule's dates, not their serials", async () => {
  const { shown, type, rule, name } = await panel(true, { formula1: '44561', formula2: '44925.5' })
  expect(shown()).toEqual(['2026-01-01', '2026-12-31 12:00:00'])
  // typing in one field shows what is typed, a number too, and leaves the other limit as it is
  type(0, '4')
  expect(shown()).toEqual(['4', '2026-12-31 12:00:00'])
  expect(rule()).toEqual({ formula1: '4', formula2: '44925.5' })
  expect(name()).not.toContain('44561')
})

it('a reopened 1900-system date shows as a date and a formula stays a formula', async () => {
  expect((await panel(true, { formula1: '=B1', formula2: '' })).shown()).toEqual(['=B1', ''])
  const other = await panel(false, { formula1: '2026-01-01', formula2: '46387' })
  expect(other.shown()).toEqual(['2026-01-01', '2026-12-31'])
})
