// SPDX-License-Identifier: Apache-2.0
// A panel that fails to draw shows a notice with Reload panel, which draws it again.
import { cleanup, fireEvent, render } from '@testing-library/svelte'
import { createRawSnippet, flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { Editor, editorContext } from '../../store/editor.svelte'
import PanelErrorBoundary from './PanelErrorBoundary.svelte'

afterEach(cleanup)

it('Reload panel draws the panel again once it no longer fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  let fail = true
  const children = createRawSnippet(() => ({
    render: () => {
      if (fail) throw new Error('the panel broke')
      return '<p class="panel-body">Canvas</p>'
    },
  }))
  const { container } = render(PanelErrorBoundary, {
    props: { panelKey: 'panel.canvas', fallbackClassName: 'canvas-stage', children },
    context: editorContext(new Editor()),
  })
  flushSync()
  const notice = container.querySelector('.panel-error')!
  expect(notice.getAttribute('role')).toBe('alert')
  expect(notice.classList).toContain('canvas-stage')
  expect(container.querySelector('.panel-body')).toBeNull()
  const reload = notice.querySelector('button')!
  expect(reload.textContent).toBe('Reload panel')

  fail = false
  await fireEvent.click(reload)
  flushSync()
  expect(container.querySelector('.panel-error')).toBeNull()
  expect(container.querySelector('.panel-body')!.textContent).toBe('Canvas')
})
