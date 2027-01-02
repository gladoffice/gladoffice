// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors/spreadsheet-screen.md, Numbers typed in the grid library's panels. The library's
// formula field is a canvas, so a stand-in says here what it holds; the real one is typed into in
// e2e/web/sheets-formulas.spec.ts.
import { act, createElement, forwardRef, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { FormulaEditor } from '@univerjs/sheets-formula-ui'
import { expect, it, vi } from 'vitest'
import { installPanelNumbers } from '../src/renderer/panel-numbers'
import { parityWorkbook } from './parity-workbook'

vi.hoisted(() => (globalThis.Path2D ??= class {} as never))
type Props = {
  initValue: string
  onChange(text: string): void
  onVerify?(valid: boolean, text: string): void
}
vi.mock('@univerjs/sheets-formula-ui', async (original) => ({
  ...(await original<object>()),
  FormulaEditor: forwardRef<unknown, Props>(({ initValue, onChange, onVerify }, _ref) => {
    useEffect(() => {
      onChange(initValue)
      // what the library finds in a text that does not begin with `=`
      onVerify?.(initValue.startsWith('='), initValue)
    }, [])
    return null
  }),
}))

it("a rule's formula typed with full-width signs is held in half-width ones", async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { runtime, dispose } = parityWorkbook({}, true, { validation: true })
  const { ComponentManager } = await import('@univerjs/ui')
  const injector = runtime.univer.__getInjector()
  injector.add([ComponentManager])
  installPanelNumbers(injector, () => false)
  const field = (initValue: string, more: object = {}) => {
    const onChange = vi.fn()
    const onVerify = vi.fn()
    const root = createRoot(document.createElement('div'))
    const props = {
      initValue: initValue as '=',
      onChange,
      onVerify,
      unitId: '',
      subUnitId: '',
      ...more,
    }
    act(() => root.render(createElement(FormulaEditor, props)))
    act(() => root.unmount())
    return [onChange.mock.lastCall, onVerify.mock.lastCall]
  }
  expect(field('＝ＳＵＭ（Ａ１，２）＞１')).toEqual([['=SUM(A1,2)>1'], [true, '=SUM(A1,2)>1']])
  expect(field('＝ＳＵＭ（Ａ１')).toEqual([['=SUM(A1'], [false, '=SUM(A1']])
  expect(field('=B1')).toEqual([['=B1'], [true, '=B1']])
  expect(field('（注）')).toEqual([['（注）'], [false, '（注）']])
  // the cell editor and the formula bar: a formula entered there is read on Enter
  expect(field('＝Ａ１', { editorId: 'cell' })).toEqual([['＝Ａ１'], [false, '＝Ａ１']])
  dispose()
  vi.unstubAllGlobals()
})
