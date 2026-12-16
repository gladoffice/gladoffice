// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The Code popover and Insert › Code (docs/spec/code-layer.md, 6)
import { fireEvent, render } from '@testing-library/svelte'
import { beforeEach, describe, expect, it } from 'vitest'
import ContextToolbar from '../components/toolbar/ContextToolbar.svelte'
import { editor } from '../store/editorStore.svelte'
import type { CodeElement } from '../types'
import { createDocument } from '../utils/factory'
import { insertCode } from './insert'
import { codeSrc, codeText, createCode, STARTERS } from './model'
import { codeDigest, isTrusted } from './trust.svelte'
import { codeErrors } from './ui.svelte'

beforeEach(() => localStorage.clear())

const current = () => editor.page.elements[0] as CodeElement

async function open(el: CodeElement = createCode({ width: 400, height: 300 })) {
  const doc = createDocument({ width: 1280, height: 720 })
  doc.pages[0]!.elements = [el]
  editor.loadDoc(doc)
  editor.select([el.id])
  const bar = render(ContextToolbar)
  await fireEvent.click(await bar.findByRole('button', { name: 'Code' }, { timeout: 15_000 }))
  return bar
}

describe('the Code popover', () => {
  it('Apply changes the script in one undo step and trusts it', async () => {
    const bar = await open()
    const before = current().src
    const script = bar.getByLabelText('Script') as HTMLTextAreaElement
    expect(script.value).toBe(STARTERS.canvas2d)
    const apply = bar.getByRole('button', { name: 'Apply' })
    expect(apply).toHaveProperty('disabled', true)
    await fireEvent.input(script, { target: { value: 'glad.render = (t) => {}' } })
    await fireEvent.click(apply)
    await expect.poll(() => codeText(current().src)).toBe('glad.render = (t) => {}')
    expect(isTrusted(await codeDigest(current().src))).toBe(true)
    expect(editor.past).toHaveLength(1)
    editor.undo()
    expect(current().src).toBe(before)
    bar.unmount()
  })

  it('Run code trusts the element script', async () => {
    const bar = await open({
      ...createCode({ width: 400, height: 300 }),
      src: codeSrc('glad.render = () => 2'),
    })
    const run = await bar.findByRole('button', { name: 'Run code' })
    expect(
      bar.getByText('This code came from another file and has not run.', { exact: false }),
    ).toBeTruthy()
    await fireEvent.click(run)
    expect(isTrusted(await codeDigest(current().src))).toBe(true)
    await expect.poll(() => bar.queryByRole('button', { name: 'Run code' })).toBeNull()
    bar.unmount()
  })

  it('the poster time is one undo step', async () => {
    const bar = await open()
    const slider = bar.getByRole('slider', { name: 'Poster time' })
    await fireEvent.pointerDown(slider)
    await fireEvent.input(slider, { target: { value: '1.5' } })
    await fireEvent.input(slider, { target: { value: '3' } })
    await fireEvent.pointerUp(slider)
    await fireEvent.change(slider)
    expect(current().posterTime).toBe(3)
    expect(editor.past).toHaveLength(1)
    editor.undo()
    expect(current()).not.toHaveProperty('posterTime')
    bar.unmount()
  })

  it('WebGL 2 swaps an untouched starter for its own', async () => {
    const bar = await open()
    await fireEvent.click(bar.getByRole('button', { name: 'WebGL 2' }))
    await expect.poll(() => current().runtime).toBe('webgl2')
    expect(codeText(current().src)).toBe(STARTERS.webgl2)
    expect(isTrusted(await codeDigest(current().src))).toBe(true)
    bar.unmount()
  })

  it('the popover tells the user the code stopped', async () => {
    const el = createCode({ width: 400, height: 300 })
    codeErrors[el.id] = 'The code stopped responding'
    try {
      const bar = await open(el)
      expect(bar.container.ownerDocument.querySelector('[data-code-error]')?.textContent).toBe(
        'The code stopped responding',
      )
      bar.unmount()
    } finally {
      delete codeErrors[el.id]
    }
  })
})

describe('Insert › Code', () => {
  it('Insert › Code adds a trusted starter that draws', async () => {
    editor.loadDoc(createDocument({ width: 1000, height: 800 }))
    await insertCode(1000, 800)
    const el = current()
    expect(el).toMatchObject({
      type: 'code',
      width: 500,
      height: 400,
      runtime: 'canvas2d',
      seek: true,
    })
    expect(codeText(el.src)).toContain('glad.render = (t) =>')
    expect(isTrusted(await codeDigest(el.src))).toBe(true)
    expect(editor.selection).toEqual([el.id])
  })
})
