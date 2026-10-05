// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useEditor } from '../../store/editorStore'
import { createDocument, createText } from '../../utils/factory'
import { LinkPopover } from './LinkPopover'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
const a = createText({ id: 'a', link: { url: 'https://a.example' } })
const b = createText({ id: 'b', link: { url: 'https://b.example' } })

beforeEach(() => {
  const doc = createDocument({ width: 400, height: 300 })
  doc.pages[0].elements = [a, b]
  useEditor.getState().loadDoc(doc)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const urlInput = () =>
  Array.from(document.querySelectorAll<HTMLInputElement>('input')).find(
    (i) => i.type !== 'checkbox',
  )

describe('LinkPopover', () => {
  it('shows the address of the element that is selected now', () => {
    act(() => root.render(<LinkPopover els={[a]} ids={['a']} />))
    act(() =>
      (
        document.querySelector(
          'button[aria-label="Link"], button[title="Link"]',
        ) as HTMLButtonElement
      ).click(),
    )
    expect(urlInput()?.value).toBe('https://a.example')
    act(() => root.render(<LinkPopover els={[b]} ids={['b']} />))
    expect(urlInput()?.value).toBe('https://b.example')
  })
})
