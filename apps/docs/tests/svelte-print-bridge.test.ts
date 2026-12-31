// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import { DEFAULT_SECTION } from '@gladoffice/docx-engine'
import PagePreview from '../src/web-svelte/PagePreview.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import type { PreviewProps } from '../src/renderer/pagination-preview-props'

vi.mock('react', () => {
  throw new Error('The native preview test must not load React')
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('Docs native preview keeps printable pages as direct editor children across updates and disposal', async () => {
  const app = document.body.appendChild(document.createElement('div'))
  app.className = 'app'
  const source = document.body.appendChild(document.createElement('div'))
  source.innerHTML = '<p>Printable content</p>'
  const before = app.appendChild(document.createElement('button'))
  before.textContent = 'Before preview'
  const after = app.appendChild(document.createElement('button'))
  after.textContent = 'After preview'
  const onExportPdf = vi.fn()
  const onClose = vi.fn()
  const props = createComponentProps<PreviewProps>({
    lang: 'en',
    source,
    section: { ...DEFAULT_SECTION },
    canvasTop: 0,
    sections: [],
    parsed: { styles: new Map(), blocks: [] },
    sectionEnds: () => new Set(),
    hfParts: {},
    colMode: 'none',
    hf: {
      header: null,
      footer: null,
      headerFirst: null,
      footerFirst: null,
      headerEven: null,
      footerEven: null,
      titlePg: false,
      evenOddHf: false,
    },
    watermark: null,
    onClose,
    onExportPdf,
  })
  const component = flushSync(() => mount(PagePreview, { target: app, anchor: after, props }))
  let mounted = true
  try {
    const preview = app.querySelector<HTMLElement>('.pagination-preview')!
    expect(preview.parentElement).toBe(app)
    expect(app.querySelectorAll('.pagination-preview')).toHaveLength(1)
    expect(
      [...app.querySelectorAll(':scope > *:not(.pagination-preview)')].some((el) =>
        el.contains(preview),
      ),
    ).toBe(false)
    expect(preview.textContent).toContain('Printable content')
    before.textContent = 'Updated sibling'
    flushSync(() => {
      props.suppressEscape = true
    })
    expect(app.querySelector('.pagination-preview')).toBe(preview)
    preview.querySelector<HTMLButtonElement>('.pv-close')!.click()
    expect(onExportPdf).toHaveBeenCalledOnce()
    const updatedExport = vi.fn()
    flushSync(() => {
      props.onExportPdf = updatedExport
    })
    preview.querySelector<HTMLButtonElement>('.pv-close')!.click()
    expect(updatedExport).toHaveBeenCalledOnce()
    expect(onExportPdf).toHaveBeenCalledOnce()
    preview.querySelectorAll<HTMLButtonElement>('.pv-close')[1].click()
    expect(onClose).toHaveBeenCalledOnce()
    before.textContent = 'Closed'
    await unmount(component)
    mounted = false
    flushSync()
    expect(app.querySelector('.pagination-preview')).toBeNull()
    expect(app.textContent).toBe('ClosedAfter preview')
  } finally {
    if (mounted) await unmount(component)
    flushSync()
  }
})
