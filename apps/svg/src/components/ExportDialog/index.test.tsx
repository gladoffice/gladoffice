import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { createIntroSample } from '../../samples/intro'
import { ExportDialog } from '.'

/**
 * jsdom has no `__TAURI_INTERNALS__`, so the dialog renders exactly as it does
 * in a browser tab: video export needs ffmpeg and therefore the desktop shell.
 */
describe('ExportDialog in a browser', () => {
  it('hides the video tab and points at the desktop app instead', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)

    flushSync(() => {
      root.render(<ExportDialog project={createIntroSample()} currentTime={0} onClose={() => undefined} />)
    })

    const tabs = [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
    expect(tabs).toEqual(['Animated SVG', 'Static SVG', 'Project JSON', 'Lottie'])
    expect(container.textContent).toContain('Video export (MP4 and GIF) is available in the desktop app.')

    flushSync(() => {
      root.unmount()
    })
    container.remove()
  })
})
