// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount } from 'svelte'
import { LANGS, type Lang } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import Print from '../src/web-svelte/Print.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte print must not import React')
})
const disposers: (() => Promise<void>)[] = []
const disconnect = vi.fn()
let resize = () => {}
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resize = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
})
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  disconnect.mockClear()
  document.body.replaceChildren()
})
function source() {
  const root = document.body.appendChild(document.createElement('div'))
  root.className = 'pagination-preview'
  root.innerHTML = [1, 2, 3]
    .map(
      (n) =>
        `<div class="pv-page"><div class="pv-sheet"><p><a href="#page-${n}">Sheet ${n}</a><span contenteditable="true" tabindex="0"></span></p><div class="pv-pageno">${n}</div></div></div>`,
    )
    .join('')
  return root
}
async function setup(root = source()) {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const target = document.body.appendChild(document.createElement('div'))
  const close = vi.fn()
  const status = vi.fn()
  const print = vi.fn<() => Promise<{ ok: boolean; error?: string }>>().mockResolvedValue({
    ok: false,
  })
  const props = createComponentProps({
    lang: 'en' as Lang,
    onClose: close,
    setStatus: status,
    previewRoot: () => root,
    print,
  })
  const component = mount(Print, { target, props })
  flushSync()
  await vi.advanceTimersByTimeAsync(500)
  await tick()
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      await unmount(component)
    }
  }
  disposers.push(dispose)
  const button = (key: Parameters<typeof translate>[1]) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.trim() === translate(props.lang, key),
    )!
  const choose = async (mode: string) => {
    target.querySelector<HTMLInputElement>(`input[value="${mode}"]`)!.click()
    await tick()
  }
  const range = () => target.querySelector<HTMLInputElement>('.print-range-input')!
  const draft = async (value: string) => {
    range().value = value
    range().dispatchEvent(new Event('input', { bubbles: true }))
    await tick()
  }
  const go = async () => {
    button('appPrintTitle').click()
    await tick()
    await Promise.resolve()
    await tick()
  }
  return {
    root,
    target,
    props,
    print,
    close,
    status,
    opener,
    dispose,
    button,
    choose,
    range,
    draft,
    go,
  }
}
it('Docs Svelte print fits source pages and validates all current and custom ranges', async () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(800)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(436)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(536)
  const ui = await setup()
  // drawn smaller, not laid out again smaller: its lines break where the printed page's do
  const shown = () => {
    const box = ui.target.querySelector<HTMLElement>('.print-preview-zoom')!
    const { transform, zoom } = (box.firstElementChild as HTMLElement).style
    return [box.style.width, box.style.height, transform, box.style.zoom || zoom || '']
  }
  // right to left, the page would stand left of the pane
  expect(ui.target.querySelector<HTMLElement>('.print-preview-zoom')!.dir).toBe('ltr')
  expect(shown()).toEqual(['400px', '500px', 'scale(0.5)', ''])
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(836)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(1036)
  resize()
  expect(shown()).toEqual(['800px', '1000px', 'scale(1)', ''])
  expect(ui.target.querySelector('.print-preview-zoom')!.textContent).toBe('Sheet 1')
  expect(ui.target.querySelector('.print-preview-zoom .pv-pageno')).toBeNull()
  expect(ui.button('appPrintTitle').disabled).toBe(false)
  ui.target
    .querySelector<HTMLButtonElement>(`[aria-label="${translate('en', 'appPrintNextPage')}"]`)!
    .click()
  await tick()
  expect(ui.target.querySelector('.print-preview-zoom')!.textContent).toBe('Sheet 2')
  await ui.choose('current')
  ui.print.mockImplementation(async () => {
    expect([...ui.root.children].map((p) => p.classList.contains('pv-print-skip'))).toEqual([
      true,
      false,
      true,
    ])
    return { ok: false }
  })
  await ui.go()
  await ui.choose('custom')
  for (const invalid of ['', 'x', '4', '3-1']) {
    await ui.draft(invalid)
    expect(ui.button('appPrintTitle').disabled).toBe(true)
  }
  await ui.draft('1,3')
  ui.print.mockImplementation(async () => {
    expect([...ui.root.children].map((p) => p.classList.contains('pv-print-skip'))).toEqual([
      false,
      true,
      false,
    ])
    return { ok: false }
  })
  await ui.go()
  expect(ui.print).toHaveBeenCalled()
  ui.root.replaceChildren()
  await vi.advanceTimersByTimeAsync(500)
  await tick()
  expect(ui.button('appPrintTitle').disabled).toBe(true)
  expect(ui.target.querySelector('.print-preview-empty')).not.toBeNull()
})
it('Docs Svelte print keeps cancelled drafts and cleans successful and failed jobs', async () => {
  const ui = await setup()
  await ui.choose('custom')
  await ui.draft('2')
  await ui.go()
  expect(ui.close).not.toHaveBeenCalled()
  expect(ui.range().value).toBe('2')
  expect(ui.root.querySelector('.pv-print-skip')).toBeNull()
  ui.print.mockResolvedValueOnce({ ok: false, error: 'Printer unavailable' })
  await ui.go()
  expect(ui.status).toHaveBeenLastCalledWith(
    translate('en', 'appPrintFailed', { error: 'Printer unavailable' }),
  )
  ui.print.mockRejectedValueOnce(new Error('Connection lost'))
  await ui.go()
  expect(ui.status).toHaveBeenLastCalledWith(
    translate('en', 'appPrintFailed', { error: 'Connection lost' }),
  )
  ui.print.mockResolvedValueOnce({ ok: true })
  await ui.go()
  expect(ui.close).toHaveBeenCalledOnce()
  expect(ui.root.querySelector('.pv-print-skip')).toBeNull()
})
it('Docs Svelte print scopes pages and releases pending jobs on disposal', async () => {
  const other = source()
  const ui = await setup()
  await ui.choose('custom')
  await ui.draft('3')
  let resolve!: (result: { ok: boolean }) => void
  ui.print.mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  ui.button('appPrintTitle').click()
  await tick()
  expect(
    ui.target.querySelector<HTMLButtonElement>('button.gladoffice-dialog-primary')!.disabled,
  ).toBe(true)
  expect(other.querySelector('.pv-print-skip')).toBeNull()
  expect(ui.root.querySelectorAll('.pv-print-skip')).toHaveLength(2)
  await ui.dispose()
  expect(ui.root.querySelector('.pv-print-skip')).toBeNull()
  expect(document.activeElement).toBe(ui.opener)
  expect(disconnect).toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1000)
  expect(vi.getTimerCount()).toBe(0)
  resolve({ ok: true })
  await tick()
  expect(ui.close).not.toHaveBeenCalled()
})
it('Docs Svelte print preserves drafts and focus through all 21 languages', async () => {
  const ui = await setup()
  await ui.choose('custom')
  await ui.draft('1,3')
  const input = ui.range()
  const clone = ui.target.querySelector('.print-preview-zoom .pv-page')
  input.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('1,3')
    expect(ui.target.querySelector('[role=dialog]')!.getAttribute('aria-label')).toBe(
      translate(lang, 'appPrintTitle'),
    )
    expect(ui.target.querySelector('.print-preview-zoom .pv-page')).toBe(clone)
  }
})
it('Docs Svelte print traps focus and ignores composition Escape', async () => {
  const ui = await setup()
  const first = ui.target.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')!
  first.focus()
  // a native modal dialog keeps Tab inside (browser E2E covers it)
  expect(ui.target.querySelector('dialog')!.open).toBe(true)
  ui.button('appPrintTitle').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true }),
  )
  expect(ui.close).not.toHaveBeenCalled()
  ui.button('appPrintTitle').dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  expect(ui.close).toHaveBeenCalledOnce()
})
it('Docs Svelte print names the error of a custom range once something is typed', async () => {
  const ui = await setup()
  await ui.choose('custom')
  await ui.draft('')
  expect(ui.range().getAttribute('aria-invalid')).not.toBe('true')
  expect(ui.range().hasAttribute('aria-describedby')).toBe(false)
  await ui.draft('4')
  expect(ui.range().getAttribute('aria-invalid')).toBe('true')
  const error = document.getElementById(ui.range().getAttribute('aria-describedby')!)
  expect(error?.textContent?.trim()).toBe('Enter pages from 1 to 3, e.g. 1,3,5-8')
  await ui.draft('1-2')
  expect(ui.range().getAttribute('aria-invalid')).not.toBe('true')
  expect(ui.range().hasAttribute('aria-describedby')).toBe(false)
})
