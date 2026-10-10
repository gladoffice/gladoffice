// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { Editor } from '@tiptap/core'
import type { Lang } from '@gladoffice/i18n'
import type { AgentWriterHandle, AgentWriterPort, AgentWriterUpdate } from '@gladoffice/platform'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { createDocsAgentWriter } from '../src/renderer/ai/agent-writer.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'
import AiWriterStatus from '../src/web-svelte/AiWriterStatus.svelte'

const cleanup: Array<() => void> = []
afterEach(() =>
  cleanup
    .splice(0)
    .reverse()
    .forEach((dispose) => dispose()),
)

it('the writer card renders progress Stop and Keep Discard in the live language', async () => {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: '<p>Original</p>',
  })
  let onUpdate!: (update: AgentWriterUpdate) => void
  let finish!: (value: { ok: boolean; html?: string; truncated?: boolean }) => void
  const handle = {
    result: new Promise((resolve) => {
      finish = resolve
    }),
    stop: vi.fn(),
    decide: vi.fn(async () => true),
  } as unknown as AgentWriterHandle
  const port: AgentWriterPort = {
    write(_request, listener) {
      onUpdate = listener
      return handle
    },
  }
  const writer = createDocsAgentWriter({
    port,
    getEditor: () => editor,
    getNumIds: () => ({ bullet: null, ordered: null }),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<{ writer: typeof writer; lang: Lang }>({ writer, lang: 'en' })
  const app = mount(AiWriterStatus, { target, props })
  cleanup.push(
    () => unmount(app),
    () => target.remove(),
    () => writer.dispose(),
    () => editor.destroy(),
  )
  flushSync()
  expect(target.textContent?.trim()).toBe('')
  const pending = writer
    .forRun({ runId: 'run', input: { afterBlockIndex: 0 } })
    .write({ plan: 'Plan', instruction: '' }, () => {})
  onUpdate({ status: 'writing', writeId: 3, html: '<p>a</p><p>b</p>', blocks: 2 })
  flushSync()
  expect(target.querySelector('[role="status"]')?.textContent).toContain(
    translate('en', 'aiWritingDocument', { blocks: 2 }),
  )
  const stop = [...target.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === translate('en', 'aiStop'),
  )!
  stop.click()
  expect(handle.stop).toHaveBeenCalledTimes(1)
  onUpdate({ status: 'partial', writeId: 3, html: '<p>a</p>', blocks: 1, reason: 'stopped' })
  props.lang = 'de'
  flushSync()
  const group = target.querySelector('[role="group"]')!
  expect(group.getAttribute('aria-label')).toBe(translate('de', 'aiPartialTitle'))
  expect(group.textContent).toContain(translate('de', 'aiPartialBody', { blocks: 1 }))
  const labels = [...group.querySelectorAll('button')].map((button) => button.textContent?.trim())
  expect(labels).toEqual([translate('de', 'aiPartialDiscard'), translate('de', 'aiPartialAdopt')])
  group.querySelectorAll('button')[1]!.click()
  await vi.waitFor(() => expect(handle.decide).toHaveBeenCalledWith(3, true))
  finish({ ok: true, html: '<p>a</p>', truncated: true })
  expect(await pending).toEqual({ ok: true, html: '<p>a</p>', truncated: true })
  flushSync()
  expect(target.querySelector('.ai-writer-card')).toBeNull()
  expect(editor.state.doc.textContent).toBe('Original')
})
