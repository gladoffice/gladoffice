// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  applyDiagramOp,
  diagramFromText,
  DiagramOpError,
  layoutGraph,
  MAX_DIAGRAM_NODES,
  mermaidText,
  notUnderstood,
  outlineText,
  type Diagram,
} from '../src'

const read = (text: string) => diagramFromText('org-chart', text)
/** the links a flowchart draws, by the nodes' texts */
function drawn(d: Diagram): string[] {
  const { links, labels } = layoutGraph(d, 1600, 1600)
  const text = (id: string) => d.nodes.find((n) => n.id === id)!.text
  return links
    .map((l) => {
      const label = labels.find(
        (a) =>
          a.id === l.id.replace(/^line:(.*>)?/, (_all, two) => (two ? `link:${two}` : 'label:')),
      )
      return `${text(l.from)}>${text(l.to)}${label ? `: ${label.text}` : ''}`
    })
    .sort()
}

const ORDER = `flowchart TD
    A([Order comes in]) --> B{In stock?}
    B -->|Yes| C[Pack it]
    B -- No --> D[Order it]
    D --> C
    C --> E([Done])`

describe('Mermaid text', () => {
  it('a flowchart comes in as an outline that draws its links', () => {
    const d = read(ORDER)
    expect(d.layout).toBe('flowchart-down')
    expect(outlineText(d)).toBe(
      '(Order comes in)\nIn stock?\n  [No] Order it\n[Yes] Pack it\n(Done)',
    )
    expect(drawn(d)).toEqual([
      'In stock?>Order it: No',
      'In stock?>Pack it: Yes',
      'Order comes in>In stock?',
      'Order it>Pack it',
      'Pack it>Done',
    ])
    expect(notUnderstood(ORDER)).toEqual([])
    expect(read('graph LR; A-->B;').layout).toBe('flowchart-right')
  })

  it('every link of a graph is drawn, and no other', () => {
    const graphs: [string, string[]][] = [
      // back, to a node of its own branch, over a step and between branches
      [
        'A-->B{q}\nB--yes-->C-->D-->A\nB--no-->E-->B',
        ['A>q', 'C>D', 'D>A', 'E>q', 'q>C: yes', 'q>E: no'],
      ],
      ['A-->B & C\nB-->D\nC-->D', ['A>B', 'A>C', 'B>D', 'C>D']],
      ['A & B-->C', ['A>C', 'B>C']],
      ['A-->B\nC-->D', ['A>B', 'C>D']],
      ['A{x}-->B-->A', ['B>x', 'x>B']],
      [
        'A{a}-->|1|B{b}\nA-->|2|C\nB-->|3|D\nB-->|4|E\nD-->F\nE-->F\nF-->G\nC-->G',
        ['C>G', 'D>F', 'E>F', 'F>G', 'a>C: 2', 'a>b: 1', 'b>D: 3', 'b>E: 4'],
      ],
      ['A-->|x|B\nA-->|y|C\nB-->|z|C', ['A>B: x', 'A>C: y', 'B>C: z']],
      ['A<-->B', ['A>B', 'B>A']],
      ['A([r])-->B([s])-->C([t])', ['r>s', 's>t']],
      ['A{only}\nB-->C', ['B>C']],
      // a branch that goes back to two steps, after one whose own branches meet
      [
        'S-->T-->A{a}\nA-->B{b}\nA-->C\nB-->D & E\nD & E-->F\nC-->S & T',
        ['C>S', 'C>T', 'D>F', 'E>F', 'S>T', 'T>a', 'a>C', 'a>b', 'b>D', 'b>E'],
      ],
    ]
    for (const [text, links] of graphs)
      for (const head of ['flowchart TD', 'flowchart LR'])
        expect(drawn(read(`${head}\n${text}`)), text).toEqual(links)
  })

  it('shapes, quotes, entities, line breaks and all kinds of links are read', () => {
    const text = `---
title: Any
---
%% a comment
graph TB
  a("One<br/>two") -.-> b["say #quot;hi#quot; (now)"]
  b ==> c((Stop)); c --- d[/Slanted/]
  d -. maybe .-> e{{Six}} == sure ==> f[(Data)]
  long-id --o f:::red`
    const d = read(text)
    expect(d.nodes.map((n) => [n.text, n.kind]).sort()).toEqual(
      [
        ['One\ntwo', undefined],
        ['say "hi" (now)', undefined],
        ['Stop', undefined],
        ['Slanted', undefined],
        ['Six', undefined],
        // the way stops here and another node comes after it
        ['Data', 'end'],
        ['long-id', undefined],
      ].sort(),
    )
    expect(drawn(d)).toContain('Slanted>Six: maybe')
    expect(drawn(d)).toContain('Six>Data: sure')
    expect(drawn(d)).toHaveLength(6)
    expect(notUnderstood(text)).toEqual(['f:::red'])
  })

  it('what is not understood is named and the rest is read', () => {
    const text = `flowchart RL
subgraph one [First]
  A --> B
end
style A fill:#f9f
A ~~~ C
A --> A
B --> ) x
click A "https://example.org"`
    expect(read(text).nodes.map((n) => n.text)).toEqual(['A', 'B'])
    expect(notUnderstood(text)).toEqual([
      'RL',
      'subgraph one [First]',
      'style A fill:#f9f',
      'A ~~~ C',
      'B --> ) x',
      'click A "https://example.org"',
      'A --> A',
    ])
    expect(() => read('flowchart TD')).toThrow(DiagramOpError)
  })

  it('more nodes than a diagram holds are refused before they are laid out', () => {
    const chain = (n: number) =>
      `flowchart TD\n${Array.from({ length: n }, (_, i) => `a${i} --> a${i + 1}`).join('\n')}`
    expect(read(chain(MAX_DIAGRAM_NODES - 1)).nodes).toHaveLength(MAX_DIAGRAM_NODES)
    expect(() => read(chain(MAX_DIAGRAM_NODES))).toThrow(/at most 500 nodes/)
    // the dialog asks as the text is typed
    expect(notUnderstood(chain(MAX_DIAGRAM_NODES))).toEqual([])
  })

  it('signs of Mermaid in a text and a start that a link returns to come back', () => {
    const d = diagramFromText('flowchart-down', '(Go)\nx\ny?\n(End)')
    d.nodes[1]!.text = 'C:\\new & "old" &lt; `code`'
    d.nodes[2]!.links = [{ to: 'n1', label: 'no | "never"' }]
    d.nodes[3]!.label = 'a|b'
    const back = diagramFromText('flowchart-down', mermaidText(d))
    expect(back.nodes.map((n) => [n.text, n.kind])).toEqual([
      ['Go', 'start'],
      ['C:\\new & "old" &lt; `code`', undefined],
      ['y?', 'decision'],
      ['End', 'end'],
    ])
    expect(drawn(back)).toEqual(drawn(d))
    expect(drawn(back)).toContain('y?>Go: no | "never"')
  })

  it('a mindmap comes in by its indents', () => {
    const text = `mindmap
  root((Trip))
    Plan
      ::icon(fa fa-map)
      Where to go
      b["When (dates)"]
    c)Pack(`
    const d = read(text)
    expect(d.layout).toBe('mind-map')
    expect(outlineText(d)).toBe('Trip\n  Plan\n    Where to go\n    When (dates)\n  Pack')
    expect(notUnderstood(text)).toEqual(['::icon(fa fa-map)'])
    // an outline that only begins like one stays an outline
    for (const own of ['mindmap\nA\nB', 'graph\n  A\n  B', 'Flowchart TD\nA'])
      expect(diagramFromText('mind-map', own).nodes).toHaveLength(own.split('\n').length)
  })

  it('a diagram comes back from its Mermaid text', () => {
    const flow = diagramFromText(
      'flowchart-right',
      '(Start)\nWrite "a" <b> #1\nGood? -> [No] Write "a" <b> #1\n  [Yes] Send\\nit\n(End)',
    )
    flow.nodes[1]!.picture = 'data:image/png;base64,AAAA'
    const text = mermaidText(flow)
    expect(text).toBe(`flowchart LR
  n1(["Start"])
  n2["Write #quot;a#quot; #lt;b#gt; #35;1"]
  n3{"Good?"}
  n4["Send<br>it"]
  n5(["End"])
  n1 --> n2
  n2 --> n3
  n3 -->|"Yes"| n4
  n4 --> n5
  n3 -->|"No"| n2`)
    const back = diagramFromText('org-chart', text, flow)
    expect(drawn(back)).toEqual(drawn(flow))
    expect(new Set(back.nodes.map((n) => n.id))).toEqual(new Set(flow.nodes.map((n) => n.id)))
    expect(back.nodes.find((n) => n.id === 'n2')).toMatchObject({
      text: 'Write "a" <b> #1',
      picture: 'data:image/png;base64,AAAA',
    })
    const map = diagramFromText('mind-map', 'Root\n  A\n    a1\n  B')
    const folded = applyDiagramOp(map, { op: 'collapse', id: 'n2' }).diagram
    expect(mermaidText(folded)).toBe(
      'mindmap\n  n1["Root"]\n    n2["A"]\n      n3["a1"]\n    n4["B"]',
    )
    expect(diagramFromText('mind-map', mermaidText(folded), folded)).toEqual(folded)
  })
})
