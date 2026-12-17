// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'
import {
  diagramBlocks,
  diagramDrawer,
  diagramKey,
  renderDiagrams,
  type DiagramBlock,
  type Diagrams,
} from '../src/diagrams'
import { previewDocument, previewPage } from '../src/preview'
import { RemoteDiagramError } from '@gladoffice/markdown-docx/diagrams'

const text =
  'Intro\n\n```mermaid\ngraph TD; A-->B\n```\n\n```js\nx()\n```\n\n```mermaid\nbad\n```\n\n' +
  "```wavedrom\n{ signal: [{ name: 'clk', wave: 'p...' }] }\n```\n"
const mermaid = (source: string): DiagramBlock => ({ lang: 'mermaid', source })
const WAVE = "{ signal: [{ name: 'clk', wave: 'p...' }] }"

describe('Diagrams in the Markdown preview', () => {
  it('finds the mermaid and wavedrom code blocks only', () => {
    expect(diagramBlocks(text)).toEqual([
      mermaid('graph TD; A-->B'),
      mermaid('bad'),
      { lang: 'wavedrom', source: WAVE },
    ])
    expect(diagramBlocks('no diagrams')).toEqual([])
  })

  it("keeps a drawing's own <use> references and drops ones to other files", async () => {
    const diagrams: Diagrams = new Map()
    await renderDiagrams([{ lang: 'wavedrom', source: WAVE }], diagrams, async () =>
      [
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
        '<defs><g id="pclk"><path d="M0 0h10"/></g></defs>',
        '<use xlink:href="#pclk"/><use href="https://example.com/x.svg#a"/></svg>',
      ].join(''),
    )
    const { svg } = diagrams.get(diagramKey({ lang: 'wavedrom', source: WAVE })) as { svg: string }
    expect(svg).toContain('<use xlink:href="#pclk"')
    expect(svg).not.toContain('example.com')
  })

  it('renders each source once, keeping failures as messages', async () => {
    const render = vi.fn(async ({ source }: DiagramBlock) => {
      if (source === 'bad') throw new Error('Parse error on line 1')
      return '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>A</text></svg>'
    })
    const diagrams: Diagrams = new Map()
    await renderDiagrams(diagramBlocks(text), diagrams, render)
    await renderDiagrams(diagramBlocks(text), diagrams, render)
    expect(render).toHaveBeenCalledTimes(3)
    expect(diagrams.get(diagramKey(mermaid('bad')))).toEqual({ error: 'Parse error on line 1' })
    const svg = diagrams.get(diagramKey(mermaid('graph TD; A-->B'))) as { svg: string }
    expect(svg.svg).toContain('<text>A</text>')
    expect(svg.svg).not.toContain('script')
  })

  it('a diagram refused for a remote load shows its source and the remote-content notice', async () => {
    const render = vi.fn(async () => {
      throw new RemoteDiagramError()
    })
    const diagrams: Diagrams = new Map()
    const source = 'flowchart LR\n  A@{ img: "https://example.com/a.png" }'
    await renderDiagrams([mermaid(source)], diagrams, render)
    const page = previewPage('markdown', '```mermaid\n' + source + '\n```\n', { diagrams })
    expect(page.removed).toBe(true)
    expect(page.html).not.toContain('<img')
    expect(page.html).toContain('<code class="language-mermaid">')
    expect(page.html).not.toContain('diagram-error')
  })

  it('an older draw finishing late keeps the diagrams the newer text needs', async () => {
    // Mermaid renders one diagram at a time, in call order.
    let queue = Promise.resolve()
    const render = ({ source }: DiagramBlock) => {
      const done = queue.then(() => new Promise<void>((resolve) => setTimeout(resolve, 5)))
      queue = done
      return done.then(() => `<svg xmlns="http://www.w3.org/2000/svg"><text>${source}</text></svg>`)
    }
    const diagrams: Diagrams = new Map()
    const draw = diagramDrawer(diagrams, render)
    // A pasted text with two diagrams; before they render, the first is deleted and
    // the second edited.
    const first = draw([mermaid('graph TD; A-->B'), mermaid('graph TD; C-->D')])
    const second = draw([mermaid('graph TD; C-->E')])
    await Promise.all([first, second])
    expect([...diagrams.keys()]).toEqual([diagramKey(mermaid('graph TD; C-->E'))])
    // A text without diagrams drops them all.
    await draw([])
    expect(diagrams.size).toBe(0)
  })

  it('shows a rendered diagram as an image, and the source while it renders or when it fails', () => {
    const diagrams: Diagrams = new Map([
      [
        diagramKey(mermaid('graph TD; A-->B')),
        { svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>A</text></svg>' },
      ],
      [diagramKey(mermaid('bad')), { error: 'Parse error on line 1' }],
    ])
    const page = previewDocument('markdown', text, { diagrams, diagramLabel: 'Diagramme' })
    expect(page).toContain('<img class="diagram" alt="Diagramme" src="data:image/svg+xml')
    expect(page).toContain('Parse error on line 1')
    expect(page).toContain('<code class="language-js">')
    // the timing diagram still renders: its source shows
    expect(page).toContain('<code class="language-wavedrom">')
    const pending = previewDocument('markdown', text, { diagrams: new Map() })
    expect(pending).toContain('graph TD; A--&gt;B')
    expect(pending).not.toContain('<img')
  })

  it('draws a WaveDrom timing diagram as SVG, and refuses a source that is not one', async () => {
    const diagrams: Diagrams = new Map()
    const blocks: DiagramBlock[] = [
      { lang: 'wavedrom', source: WAVE },
      { lang: 'wavedrom', source: '{ hello: 1 }' },
      { lang: 'wavedrom', source: 'alert(1)' },
    ]
    await renderDiagrams(blocks, diagrams)
    const drawn = diagrams.get(diagramKey(blocks[0]!)) as { svg: string }
    expect(drawn.svg).toMatch(/^<svg[\s\S]*<\/svg>$/)
    expect(drawn.svg).toContain('clk')
    expect(diagrams.get(diagramKey(blocks[1]!))).toHaveProperty('error')
    expect(diagrams.get(diagramKey(blocks[2]!))).toHaveProperty('error')
  })
})
