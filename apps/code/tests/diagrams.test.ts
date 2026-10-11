// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import { diagramDrawer, mermaidBlocks, renderDiagrams, type Diagrams } from '../src/diagrams'
import { previewDocument } from '../src/preview'

const text =
  'Intro\n\n```mermaid\ngraph TD; A-->B\n```\n\n```js\nx()\n```\n\n```mermaid\nbad\n```\n'

describe('Mermaid diagrams in the Markdown preview', () => {
  it('finds the mermaid code blocks only', () => {
    expect(mermaidBlocks(text)).toEqual(['graph TD; A-->B', 'bad'])
    expect(mermaidBlocks('no diagrams')).toEqual([])
  })

  it('renders each source once, keeping failures as messages', async () => {
    const render = vi.fn(async (source: string) => {
      if (source === 'bad') throw new Error('Parse error on line 1')
      return '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>A</text></svg>'
    })
    const diagrams: Diagrams = new Map()
    await renderDiagrams(mermaidBlocks(text), diagrams, render)
    await renderDiagrams(mermaidBlocks(text), diagrams, render)
    expect(render).toHaveBeenCalledTimes(2)
    expect(diagrams.get('bad')).toEqual({ error: 'Parse error on line 1' })
    const svg = diagrams.get('graph TD; A-->B') as { svg: string }
    expect(svg.svg).toContain('<text>A</text>')
    expect(svg.svg).not.toContain('script')
  })

  it('an older draw finishing late keeps the diagrams the newer text needs', async () => {
    // Mermaid renders one diagram at a time, in call order.
    let queue = Promise.resolve()
    const render = (source: string) => {
      const done = queue.then(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
      queue = done
      return done.then(() => `<svg xmlns="http://www.w3.org/2000/svg"><text>${source}</text></svg>`)
    }
    const diagrams: Diagrams = new Map()
    const draw = diagramDrawer(diagrams, render)
    // A pasted text with two diagrams; before they render, the first is deleted and
    // the second edited.
    const first = draw(['graph TD; A-->B', 'graph TD; C-->D'])
    const second = draw(['graph TD; C-->E'])
    await Promise.all([first, second])
    expect([...diagrams.keys()]).toEqual(['graph TD; C-->E'])
    // A text without diagrams drops them all.
    await draw([])
    expect(diagrams.size).toBe(0)
  })

  it('shows a rendered diagram as an image, and the source while it renders or when it fails', () => {
    const diagrams: Diagrams = new Map([
      ['graph TD; A-->B', { svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>' }],
      ['bad', { error: 'Parse error on line 1' }],
    ])
    const page = previewDocument('markdown', text, { diagrams, diagramLabel: 'Diagramme' })
    expect(page).toContain('<img class="diagram" alt="Diagramme" src="data:image/svg+xml')
    expect(page).toContain('Parse error on line 1')
    expect(page).toContain('<code class="language-js">')
    const pending = previewDocument('markdown', text, { diagrams: new Map() })
    expect(pending).toContain('graph TD; A--&gt;B')
    expect(pending).not.toContain('<img')
  })
})
