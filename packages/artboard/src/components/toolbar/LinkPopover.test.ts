// SPDX-License-Identifier: Apache-2.0
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// @vitest-environment jsdom
import { fireEvent, render } from '@testing-library/svelte'
import { beforeEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createText } from '../../utils/factory'
import LinkPopover from './LinkPopover.svelte'

const a = createText({ id: 'a', link: { url: 'https://a.example' } })
const b = createText({ id: 'b', link: { url: 'https://b.example' } })

beforeEach(() => {
  const doc = createDocument({ width: 400, height: 300 })
  doc.pages[0].elements = [a, b]
  editor.loadDoc(doc)
})

const urlInput = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>('input')).find(
    (i) => i.type !== 'checkbox',
  )

describe('LinkPopover', () => {
  it('shows the address of the element that is selected now', async () => {
    const { rerender } = render(LinkPopover, { els: [a], ids: ['a'] })
    await fireEvent.click(
      document.querySelector(
        'button[aria-label="Link"], button[title="Link"]',
      ) as HTMLButtonElement,
    )
    expect(urlInput()?.value).toBe('https://a.example')
    await rerender({ els: [b], ids: ['b'] })
    expect(urlInput()?.value).toBe('https://b.example')
  })
})
