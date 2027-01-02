// SPDX-License-Identifier: Apache-2.0
// The Text tool (docs/spec/tools.md, Text). jsdom has no Worker: the work runs inline.
import type { ComparedRow } from '@gladoffice/tools-core/text'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const broken = vi.hoisted(() => ({ now: false }))
vi.mock('../../src/tools/text/job', async (original) => {
  const job = await original<typeof import('../../src/tools/text/job')>()
  const runTextJob: typeof job.runTextJob = (given) => {
    if (broken.now) throw new Error('broken')
    return job.runTextJob(given)
  }
  return { ...job, runTextJob }
})
import { setLanguage } from '../../src/i18n/runtime.svelte'
import { forgetKept } from '../../src/tools/kept.svelte'
import { folded } from '../../src/tools/text/folded'
import Tool from '../../src/tools/text/Tool.svelte'
import { latest } from '../../src/tools/text/work'

let tool: Record<string, unknown> | undefined
beforeEach(() => {
  location.hash = '#/tools/text'
  forgetKept()
  broken.now = false
})
afterEach(async () => {
  if (tool) await unmount(tool)
  tool = undefined
  document.body.replaceChildren()
})
const open = () => {
  tool = mount(Tool, { target: document.body })
  flushSync()
}
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const fields = () => [...document.querySelectorAll('textarea')]
const type = (field: HTMLTextAreaElement, text: string) => {
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
const count = (name: string) => $(`[data-count="${name}"]`).textContent

describe('the Text tool', () => {
  it('counts as one types and changes the text in place', async () => {
    open()
    const [text] = fields()
    expect(count('words')).toBe('0')
    expect($<HTMLButtonElement>('[data-change="upper"]').disabled).toBe(true)
    type(text!, 'b two\na one\n\na one')
    await vi.waitFor(() => expect(count('words')).toBe('6'))
    expect([count('lines'), count('paragraphs'), count('characters')]).toEqual(['4', '3', '18'])
    $('[data-change="duplicates"]').click()
    await vi.waitFor(() => expect(text!.value).toBe('b two\na one\n'))
    await vi.waitFor(() => expect(count('words')).toBe('4'))
    $('[data-change="sortUp"]').click()
    await vi.waitFor(() => expect(text!.value).toBe('a one\nb two\n'))
    $('[data-change="sortUp"]').click()
    await vi.waitFor(() => expect($('[role="status"]').textContent).toBe('Nothing to change'))
  })

  it('writes its numbers in the digits of every other tool, in Arabic too', async () => {
    await setLanguage('ar')
    open()
    type(fields()[0]!, 'one two')
    const two = new Intl.NumberFormat('ar').format(2)
    await vi.waitFor(() => expect(count('words')).toBe(two))
    await setLanguage('en')
  })

  it('a count that fails leaves no numbers of the text before', async () => {
    open()
    const [text] = fields()
    type(text!, 'one')
    await vi.waitFor(() => expect(count('words')).toBe('1'))
    broken.now = true
    type(text!, 'one two')
    await vi.waitFor(() => expect($('[role="alert"]').textContent).toContain('broken'))
    expect([count('words'), count('reading')]).toEqual(['–', '–'])
  })

  it('takes each change back and does it again', async () => {
    open()
    const [text] = fields()
    const undo = $<HTMLButtonElement>('[data-undo]')
    const key = (key: string, shiftKey = false) => {
      const event = new KeyboardEvent('keydown', {
        key,
        shiftKey,
        ctrlKey: true,
        bubbles: true,
        cancelable: true,
      })
      text!.dispatchEvent(event)
      flushSync()
      return event.defaultPrevented
    }
    const press = () => {
      undo.click()
      flushSync()
      return text!.value
    }
    type(text!, 'b\na')
    expect(undo.disabled).toBe(true)
    $('[data-change="upper"]').click()
    await vi.waitFor(() => expect(text!.value).toBe('B\nA'))
    $('[data-change="sortUp"]').click()
    await vi.waitFor(() => expect(text!.value).toBe('A\nB'))
    expect([key('z'), text!.value]).toEqual([true, 'B\nA'])
    expect([key('Z', true), text!.value]).toEqual([true, 'A\nB'])
    // what is typed after a change is the browser's to undo, and the button's as a whole
    type(text!, 'A\nBc')
    expect(key('z')).toBe(false)
    expect([press(), press(), press()]).toEqual(['A\nB', 'B\nA', 'b\na'])
    expect(undo.disabled).toBe(true)
    expect(key('z')).toBe(false)
  })

  it('compares two texts, with signs and not only colours', async () => {
    open()
    const [edit, compare] = document.querySelectorAll<HTMLElement>('[role="tab"]')
    compare!.click()
    flushSync()
    expect(location.hash).toBe('#/tools/text?view=compare')
    const [, before, after] = fields()
    type(before!, 'one\nthe big dog')
    expect($('[data-row]')).toBeNull()
    type(after!, 'one\nthe small dog\nnew')
    await vi.waitFor(() =>
      expect(
        [...document.querySelectorAll<HTMLElement>('[data-row]')].map((row) => row.dataset.row),
      ).toEqual(['same', 'changed', 'added']),
    )
    expect($('[data-row="changed"] del').textContent).toBe('big')
    expect($('[data-row="changed"] ins').textContent).toBe('small')
    expect($('[data-row="added"]').textContent).toContain('Added:')
    type(after!, 'one\nthe big dog')
    await vi.waitFor(() => expect($('[data-compare-same]')).not.toBeNull())
    // the texts stay when the other tab is looked at
    edit!.click()
    flushSync()
    expect(location.hash).toBe('#/tools/text')
    expect(before!.value).toBe('one\nthe big dog')
  })
})

it('long runs of unchanged lines are folded, a few lines beside a change stay', () => {
  const rows = [...'s'.repeat(10), 'c', ...'s'.repeat(9), 'c', ...'s'.repeat(5)].map(
    (kind): ComparedRow => ({ kind: kind === 's' ? 'same' : 'changed' }),
  )
  const shape = (opened: number[]) =>
    folded(rows, new Set(opened)).map((each) => each.hidden ?? each.at)
  expect(shape([])).toEqual([7, 7, 8, 9, 10, 11, 12, 13, 3, 17, 18, 19, 20, 21, 22, 23, 24, 25])
  expect(shape([0, 14])).toEqual(rows.map((_, at) => at))
})

it('runs once at a time and then for the newest state only', async () => {
  const seen: number[] = []
  const run = latest(async (value: number) => {
    await Promise.resolve()
    seen.push(value)
  })
  void run(1)
  void run(2)
  await run(3)
  expect(seen).toEqual([1, 3])
})
