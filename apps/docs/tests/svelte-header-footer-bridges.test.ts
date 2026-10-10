// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import type { HfEditorHandle } from '@gladoffice/docs-core/editor/hf-editor'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import HeaderFooter from '../src/web-svelte/HeaderFooter.svelte'
import HeaderFooterTools from '../src/web-svelte/HeaderFooterTools.svelte'
import PageNotes from '../src/web-svelte/PageNotes.svelte'
import type { HeaderFooterProps } from '../src/renderer/header-footer-ui'
import { renderNative } from './helpers/native-component'
vi.mock('react', () => {
  throw new Error('Native header/footer controls must not import React')
})
// jsdom has no Range geometry for Tiptap's deferred scrollIntoView.
// The test explicitly focuses the real editor view instead.
beforeEach(() => {
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 0),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
it('updates header/footer callbacks and disposes its owned editor without committing a stale draft', async () => {
  const app = document.body.appendChild(document.createElement('div'))
  app.className = 'app'
  const commit = vi.fn(),
    editing = vi.fn()
  const incoming: HeaderFooterProps = {
    lang: 'en',
    readOnly: false,
    kind: 'header' as const,
    value: { text: 'Initial' },
    ownerKey: 'first',
    onCommit: commit,
    onEditingChange: editing,
  }
  const view = renderNative(HeaderFooter, incoming, app)
  const render = (props = incoming) => view.update(props)
  try {
    await render()
    app.querySelector('.page-hf')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    const handle = editing.mock.calls[0][1] as HfEditorHandle
    handle.editor.view.focus()
    handle.editor.commands.insertContent('Draft')
    const pm = app.querySelector('.page-hf-editor')
    const latestCommit = vi.fn()
    await render({ ...incoming, onCommit: latestCommit, value: { text: 'Unrelated rerender' } })
    expect(app.querySelector('.page-hf-editor')).toBe(pm)
    expect(handle.editor.getText()).toContain('Draft')
    handle.exit()
    flushSync()
    expect(latestCommit).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
    app.querySelector('.page-hf')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    flushSync()
    const stale = editing.mock.calls.filter((call) => call[0]).at(-1)![1] as HfEditorHandle
    stale.editor.commands.insertContent('Stale draft')
    await render({
      ...incoming,
      onCommit: latestCommit,
      ownerKey: 'replacement',
      value: { text: 'Replacement' },
    })
    expect(stale.editor.isDestroyed).toBe(true)
    expect(latestCommit).toHaveBeenCalledTimes(1)
    expect(commit).not.toHaveBeenCalled()
    expect(app.querySelector('.page-hf')?.textContent).toBe('Replacement')
    expect(getActiveSubEditor()).toBeNull()
  } finally {
    await view.unmount()
  }
})
it('preserves native tool and note actions with live permission updates', async () => {
  const host = document.body.appendChild(document.createElement('div'))
  const onAction = vi.fn(),
    onEdit = vi.fn(),
    onDelete = vi.fn()
  const tools = renderNative(
    HeaderFooterTools,
    {
      lang: 'en',
      info: {
        kind: 'header',
        section: 0,
        sectionCount: 1,
        variant: 'default',
        linked: null,
        headerDistTwips: 720,
        footerDistTwips: 720,
        titlePg: false,
        evenOddHf: false,
      },
      dropdown: null,
      setDropdown: () => {},
      onAction,
      canEdit: true,
    },
    host.appendChild(document.createElement('div')),
  )
  const footnotes = renderNative(
    PageNotes,
    {
      lang: 'en',
      kind: 'footnote',
      notes: [{ id: 'f', text: 'Footnote' }],
      skipIds: new Set<string>(),
      onEdit,
      onDelete,
      canEdit: true,
    },
    host.appendChild(document.createElement('div')),
  )
  const endnotes = renderNative(
    PageNotes,
    {
      lang: 'en',
      kind: 'endnote',
      notes: [{ id: 'e', text: 'Endnote' }],
      top: 100,
      onEdit,
      onDelete,
      canEdit: true,
    },
    host.appendChild(document.createElement('div')),
  )
  const render = (canEdit: boolean) => {
    tools.update({ canEdit })
    footnotes.update({ canEdit })
    endnotes.update({ canEdit })
  }
  try {
    await render(true)
    host.querySelector<HTMLButtonElement>('.page-note-btn')!.click()
    expect(onEdit).toHaveBeenCalledExactlyOnceWith('f')
    await render(false)
    expect(
      [...host.querySelectorAll<HTMLButtonElement>('.page-note-btn')].every(
        (button) => button.disabled,
      ),
    ).toBe(true)
    expect(host.querySelector<HTMLElement>('.page-endnotes')?.style.top).toBe('100px')
    host.querySelector<HTMLButtonElement>('.hf-close')!.click()
    expect(onAction).toHaveBeenCalledExactlyOnceWith({ type: 'close' })
  } finally {
    await tools.unmount()
    await footnotes.unmount()
    await endnotes.unmount()
  }
})
