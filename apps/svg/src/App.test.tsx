import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import App from './App'

describe('App', () => {
  it('renders the editor shell', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    flushSync(() => {
      root.render(<App />)
    })

    expect(container.textContent).toContain('SVG Frames')
    expect(
      container.querySelector('[aria-label="800 by 600 artboard"]'),
    ).not.toBeNull()

    flushSync(() => {
      root.unmount()
    })
    container.remove()
  })
})
