// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Translate document dialog (docs/spec/translate-document.md).
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import TranslateDocumentDialog from '../src/TranslateDocumentDialog.svelte'
import { AskProviderError } from '../src/ask-provider'
import {
  translatePrompt,
  type TranslateChoice,
  type TranslateHost,
  type TranslateResult,
} from '../src/translate-document'

const mounted: ReturnType<typeof mount>[] = []
beforeEach(() => {
  // jsdom has no modal dialogs
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true
  }
  HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
    this.open = false
  }
})
afterEach(async () => {
  for (const component of mounted.splice(0)) await unmount(component)
  document.body.replaceChildren()
  localStorage.clear()
})

const DONE: TranslateResult = { count: 3, failed: [] }

function show(host: Partial<TranslateHost> = {}) {
  const run = vi.fn<TranslateHost['run']>(async () => DONE)
  const onClose = vi.fn()
  mounted.push(
    mount(TranslateDocumentDialog, {
      target: document.body,
      props: {
        host: { pages: 'slide', run, ...host },
        lang: 'fr',
        prompt: (choice: TranslateChoice) => translatePrompt(choice, 'docs_read'),
        onClose,
      },
    }),
  )
  flushSync()
  const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!
  return { run, onClose, find, start: () => fireEvent.submit(find('form')) }
}
const radios = () => [...document.querySelectorAll<HTMLInputElement>('input[type=radio]')]

it('the copy is the default, and Translate runs with the language and terms', async () => {
  const open = vi.fn()
  const run = vi.fn<TranslateHost['run']>(async () => ({ ...DONE, open }))
  const { find, start, onClose } = show({ run })
  expect(radios().map((radio) => radio.checked)).toEqual([true, false])
  await fireEvent.input(find('textarea'), { target: { value: 'Glad = Glad' } })
  await start()
  // nothing to report: the copy opens at once
  await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
  expect(open).toHaveBeenCalledTimes(1)
  expect(run.mock.calls[0]![0]).toEqual({ lang: 'fr', terms: 'Glad = Glad', replace: false })
})

it('the terms are there the next time, and none are after they were cleared', async () => {
  const first = show()
  await fireEvent.input(first.find('textarea'), { target: { value: 'Glad = Glad' } })
  await first.start()
  await unmount(mounted.pop()!)
  const next = show()
  expect(next.find<HTMLTextAreaElement>('textarea').value).toBe('Glad = Glad')
  await fireEvent.input(next.find('textarea'), { target: { value: ' ' } })
  await next.start()
  await unmount(mounted.pop()!)
  expect(show().find<HTMLTextAreaElement>('textarea').value).toBe('')
})

it('a workbook lists by cell what stays because something compares with it', async () => {
  const open = vi.fn()
  const { start } = show({
    run: async () => ({
      ...DONE,
      kept: [
        { place: 'cell', at: 'Costs!B2', text: 'open', why: 'compared' },
        { place: 'comment', at: 'Costs!C1', text: 'Agreed', why: 'thread' },
      ],
      open,
    }),
  })
  await start()
  await vi.waitFor(() => expect(document.querySelectorAll('li')).toHaveLength(2))
  const [cell, comment] = [...document.querySelectorAll('li')].map((li) => li.textContent)
  expect(cell).toMatch(/Costs!B2.*open/)
  expect(comment).toMatch(/Costs!C1.*Agreed/)
  expect(document.querySelectorAll('.report .heading')).toHaveLength(2)
  expect(open).not.toHaveBeenCalled()
})

it('cancel stops the run and closes', async () => {
  let signal: AbortSignal | undefined
  const { find, start, onClose } = show({
    run: (_choice, progress) => {
      signal = progress.signal
      progress.onProgress(2, 8)
      return new Promise(() => {})
    },
  })
  await start()
  flushSync()
  expect(find('[role=status]').textContent).toMatch(/2.*8/)
  await fireEvent.click(find('[data-translate-cancel]'))
  expect(signal!.aborted).toBe(true)
  expect(onClose).toHaveBeenCalledTimes(1)
})

it('the result lists what stayed and what overflows', async () => {
  const open = vi.fn()
  const { find, start, onClose } = show({
    run: async () => ({
      count: 3,
      failed: [{ place: 'notes', page: 2, text: '<1>Say</1> this' }],
      overflow: [{ place: 'textBox', page: 1, text: 'Titre' }],
      open,
    }),
  })
  await start()
  await vi.waitFor(() => expect(find('[data-translate-done]')).toBeTruthy())
  const items = [...document.querySelectorAll('li')].map((li) => li.textContent)
  expect(items[0]).toMatch(/2.*Say this/)
  expect(items[1]).toMatch(/1.*Titre/)
  expect(open).not.toHaveBeenCalled()
  await fireEvent.click(find('[data-translate-open]'))
  await vi.waitFor(() => expect(onClose).toHaveBeenCalled())
  expect(open).toHaveBeenCalledTimes(1)
})

it('the pages of a PDF whose text cannot be read are named', async () => {
  const open = vi.fn()
  const { find, start } = show({ run: async () => ({ ...DONE, notRead: [2, 5], open }) })
  await start()
  await vi.waitFor(() => expect(find('[data-translate-not-read]').textContent).toMatch(/2, 5/))
  expect(open).not.toHaveBeenCalled()
})

it("a provider's problem is told, and the form stays for another try", async () => {
  const { find, start } = show({
    run: async () => {
      throw new AskProviderError('The key is wrong.')
    },
  })
  await start()
  await vi.waitFor(() => expect(find('[role=alert]').textContent).toBe('The key is wrong.'))
  expect(find<HTMLButtonElement>('[data-translate-start]').disabled).toBe(false)
})

it('the copy of a protected PDF is said to be unprotected before Translate', () => {
  show({ replaceOff: 'locked', unprotected: true })
  expect(document.querySelector('[data-translate-unprotected]')?.textContent).toMatch(
    /not protected/,
  )
})

it('replace is off with its reason', () => {
  show({ replaceOff: 'tracked' })
  expect(radios()[1]!.disabled).toBe(true)
  expect(document.querySelector('[data-replace-off=tracked]')?.textContent).toMatch(/Track Changes/)
})

it('with copy prompt the request goes to the dock, for the open document', async () => {
  const handOver = vi.fn<(prompt: string) => void>()
  const { run, start, onClose } = show({ handOver })
  expect(radios()).toEqual([])
  await start()
  expect(run).not.toHaveBeenCalled()
  expect(onClose).toHaveBeenCalledTimes(1)
  const prompt = handOver.mock.calls[0]![0]
  expect(prompt).toContain('French (fr)')
  expect(prompt).toContain('writeTexts')
  expect(prompt.length).toBeLessThan(4096)
})
