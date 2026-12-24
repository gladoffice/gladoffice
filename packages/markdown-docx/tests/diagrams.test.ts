// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it, vi } from 'vitest'

const render = vi.fn(async () => ({ svg: '<svg/>' }))
vi.mock('mermaid', () => ({ default: { initialize: vi.fn(), render } }))

const { drawDiagram, RemoteDiagramError } = await import('../src/diagrams')

describe('Mermaid diagrams', () => {
  it('a mermaid source that names a picture or loads CSS is refused before Mermaid loads', async () => {
    const refused = [
      'flowchart LR\n  A@{ img: "https://example.com/a.png", label: "A" }',
      'flowchart LR\n  A@{ shape: image, "\\u0069mg": "https://example.com/a.png" }',
      // a brace inside a quoted label does not end the node's metadata
      'flowchart LR\n  A@{ label: "a}b", img: "https://example.com/a.png" }',
      // a sequence diagram's participant properties draw their icon as an image
      'sequenceDiagram\n  participant A\n  properties A: {"icon": "https://example.com/i.svg"}',
      'sequenceDiagram\n  participant A\n  properties A: {"icon": "@clock", "icon": "//example.com/i.svg"}',
      'sequenceDiagram\n  participant A\n  properties \n A: {"\\u0069con": "https://example.com/i.svg"}',
      'sequenceDiagram\n  participant A\n  properties A: {"ic<b></b>on": "https://example.com/i.svg"}',
      'flowchart LR\n  A-->B\n  style A fill:url(https://example.com/p.svg#p)',
      'flowchart LR\n  A-->B\n  classDef far background-image:u\\72l(https://example.com/b.png)',
      '%%{init: {"themeCSS": "@import url(https://example.com/t.css);"}}%%\nflowchart LR\n  A-->B',
      '%%{init: {"themeCSS": ".node rect { fill: url(\'https://example.com/f.svg#f\') }"}}%%\nflowchart LR\n  A-->B',
      '---\nconfig:\n  themeCSS: "@import url(https://example.com/t.css);"\n---\nflowchart LR\n  A-->B',
      'flowchart LR; A-->B; style A fill:url(https://example.com/p.svg#p)',
    ]
    for (const source of refused)
      await expect(drawDiagram({ lang: 'mermaid', source }), source).rejects.toBeInstanceOf(
        RemoteDiagramError,
      )
    expect(render).not.toHaveBeenCalled()
    // colours and node names that only look like CSS functions still draw
    await expect(
      drawDiagram({
        lang: 'mermaid',
        source: 'flowchart LR\n  src(Source files)-->image(Build image)\n  style src fill:#f9f',
      }),
    ).resolves.toBe('<svg/>')
    // properties without an icon, and Mermaid's own icons, load nothing
    await expect(
      drawDiagram({
        lang: 'mermaid',
        source:
          'sequenceDiagram\n  participant A\n  properties A: {"class": "wide", "icon": "@clock"}\n  A->>B: see <b>https://example.com</b>',
      }),
    ).resolves.toBe('<svg/>')
    expect(render).toHaveBeenCalledTimes(2)
  })
})
