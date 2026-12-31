// SPDX-License-Identifier: Apache-2.0
// Mermaid flowchart and mindmap text in and out (docs/spec/diagrams.md, Mermaid text). A flowchart
// there is a graph; here it is an outline whose order draws most links and `links` the others.
import { flowsOf } from './flowchart'
import {
  isFlowchart,
  MAX_DIAGRAM_NODES,
  MAX_NODE_LINKS,
  subtreeEnd,
  type Diagram,
  type DiagramLayout,
  type DiagramNode,
} from './model'

export interface MermaidText {
  layout: DiagramLayout
  /** each with the id the text gives it */
  nodes: DiagramNode[]
  /** what was left out, as the text says it */
  skipped: string[]
}

interface Edge {
  from: string
  to: string
  label?: string
}
type Parsed = { text: string; round?: boolean; decision?: boolean }

const HEAD = /^(?:flowchart|graph)(?:\s+(TB|TD|BT|LR|RL))?\s*(?:;(.*))?$/
const ARROW = /--|==|-\./
/** the longest first: `([` is no `(` */
const BRACKETS: [string, string[], Partial<Parsed>?][] = [
  ['(((', [')))'], { round: true }],
  ['((', ['))'], { round: true }],
  ['([', ['])'], { round: true }],
  ['(', [')']],
  ['[[', [']]']],
  ['[(', [')]']],
  ['[/', ['/]', '\\]']],
  ['[\\', ['\\]', '/]']],
  ['[', [']']],
  ['{{', ['}}']],
  ['{', ['}'], { decision: true }],
  ['>', [']']],
]
/** a mind map's further ones: a bang and a cloud */
const CLOUDS: typeof BRACKETS = [
  ['))', ['((']],
  [')', ['(']],
]
const ID = /^(?:[\p{L}\p{N}_.]|-(?![-.>]))+/u
const LINK =
  /^(<|[xo](?=--|==|-\.))?(?:(?:--+|==+)(?:>|[xo](?=[\s|]|$))|---+|===+|-\.+-(?:>|[xo](?=[\s|]|$))?)/
const TEXT_LINK =
  /^(<|[xo](?=--|==|-\.))?(?:--\s*(.+?)\s*--+[->xo]|==\s*(.+?)\s*==+[=>xo]|-\.\s*(.+?)\s*\.+-[>xo]?)/
const STYLING =
  /^(?:subgraph|style|classDef|class|linkStyle|click|direction|title|accTitle|accDescr)\b(?!\s*(?:--|==|-\.|[[({&<]))/

const ENTITIES: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', nbsp: ' ' }
/** a label as text: quotes, `<br>` and entities */
const plain = (s: string) =>
  s
    .trim()
    .replace(/^"([^]*)"$/, '$1')
    .replace(/^`([^]*)`$/, '$1')
    .replace(/<br\s*\/?>|\\n/gi, '\n')
    .replace(/[#&](?:#?(\d+)|(\w+));/g, (all, code: string, name: string) =>
      code && Number(code) <= 0x10ffff
        ? String.fromCodePoint(Number(code))
        : (ENTITIES[name] ?? all),
    )
    .trim()

/** a shape's brackets and text at the start of `s`, and how long they are */
function shapeAt(s: string, brackets = BRACKETS): (Parsed & { length: number }) | null {
  for (const [open, closes, kind] of brackets) {
    if (!s.startsWith(open)) continue
    const from = open.length + /^\s*/.exec(s.slice(open.length))![0].length
    const quoted = s[from] === '"' ? s.indexOf('"', from + 1) + 1 : from
    if (!quoted) return null
    const ends = closes.map((c) => ({ c, at: s.indexOf(c, quoted) })).filter((e) => e.at >= 0)
    if (!ends.length) continue
    const end = ends.reduce((a, b) => (b.at < a.at ? b : a))
    return { ...kind, text: plain(s.slice(open.length, end.at)), length: end.at + end.c.length }
  }
  return null
}

/** the text's lines without comments, front matter, a Markdown fence and blank ones */
function linesOf(text: string): string[] {
  return text
    .replace(/^\s*---\r?\n[^]*?\n\s*---\s*(?:\n|$)/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() && !/^\s*(?:%%|```)/.test(l))
}

/** Mermaid's flowchart or mindmap; null when the text is none */
export function readMermaid(text: string): MermaidText | null {
  const [first = '', ...rest] = linesOf(text)
  const head = HEAD.exec(first.trim())
  if (head) {
    const lines = [head[2] ?? '', ...rest]
    if (head[1] || lines.some((l) => ARROW.test(l))) return readFlowchart(lines, head[1])
  }
  if (first.trim() !== 'mindmap' || !rest.length) return null
  const indents = rest.map((l) => /^\s*/.exec(l)![0].length)
  // an outline may have this word as its root: Mermaid's own has one node under it
  const one = indents.filter((n) => n <= indents[0]!).length === 1
  return one && indents[0]! > 0 ? readMindmap(rest) : null
}

function readMindmap(lines: readonly string[]): MermaidText {
  const nodes: DiagramNode[] = []
  const skipped: string[] = []
  const open: number[] = []
  for (const line of lines) {
    const s = line.trim()
    if (/^:::?/.test(s)) {
      skipped.push(s)
      continue
    }
    const indent = /^\s*/.exec(line)![0].replace(/\t/g, '  ').length
    while (open.length && open.at(-1)! >= indent) open.pop()
    const id = /^[^\s()[\]{}"]*/.exec(s)![0]
    const shape = shapeAt(s.slice(id.length), [...BRACKETS, ...CLOUDS])
    const whole = shape && id.length + shape.length === s.length
    nodes.push({
      id: whole && id ? id : `${nodes.length + 1}`,
      text: whole ? shape.text : plain(s),
      level: open.length,
    })
    open.push(indent)
  }
  return { layout: 'mind-map', nodes, skipped }
}

function readFlowchart(lines: readonly string[], direction = 'TD'): MermaidText {
  const found = new Map<string, Parsed>()
  const edges: Edge[] = []
  const skipped: string[] = []
  if (direction === 'BT' || direction === 'RL') skipped.push(direction)
  for (const line of lines)
    for (const statement of line.match(/(?:"[^"]*"|[#&]\w+;|[^;"])+/g) ?? []) {
      const s = statement.replace(/;$/, '').trim()
      if (!s || s === 'end') continue
      if (STYLING.test(s) || !readStatement(s, found, edges, skipped)) skipped.push(s)
    }
  const ways = new Map<string, Edge>()
  for (const e of edges) {
    const key = `${e.from}>${e.to}`
    if (e.from === e.to || ways.has(key)) skipped.push(`${e.from} --> ${e.to}`)
    else ways.set(key, e)
  }
  return {
    layout: direction === 'LR' || direction === 'RL' ? 'flowchart-right' : 'flowchart-down',
    // too many are refused by their number (outline-text.ts), without the walk
    nodes:
      found.size > MAX_DIAGRAM_NODES
        ? [...found].map(([id, { text }]) => ({ id, text, level: 0 }))
        : outlineOf(found, [...ways.values()], skipped),
    skipped,
  }
}

/** one statement, `a & b --> c` and on; false, with nothing read, when any of it is unknown */
function readStatement(
  s: string,
  found: Map<string, Parsed>,
  edges: Edge[],
  skipped: string[],
): boolean {
  const nodes = new Map<string, Parsed>()
  const links: Edge[] = []
  const notes: string[] = []
  let at = 0
  const take = (length: number) => {
    at += length
    at += /^\s*/.exec(s.slice(at))![0].length
  }
  const group = (): string[] | null => {
    const ids: string[] = []
    for (;;) {
      const id = ID.exec(s.slice(at))?.[0]
      if (!id) return null
      at += id.length
      const shape = shapeAt(s.slice(at))
      if (shape) {
        at += shape.length
        const { length: _length, ...node } = shape
        nodes.set(id, node)
      }
      const more = /^@\{[^}]*\}|^:::[\w-]+/.exec(s.slice(at))?.[0]
      if (more) notes.push(id + more)
      take(more?.length ?? 0)
      ids.push(id)
      if (s[at] !== '&') return ids
      take(1)
    }
  }
  let from = group()
  const seen = [...(from ?? [])]
  while (from && at < s.length) {
    const rest = s.slice(at)
    const link = LINK.exec(rest) ?? TEXT_LINK.exec(rest)
    if (!link) return false
    take(link[0].length)
    const piped = /^\|\s*("[^"]*"|[^|]*?)\s*\|/.exec(s.slice(at))
    if (piped) take(piped[0].length)
    const label = plain(piped?.[1] ?? link[2] ?? link[3] ?? link[4] ?? '')
    const to = group()
    if (!to) return false
    seen.push(...to)
    for (const a of from)
      for (const b of to) {
        links.push({ from: a, to: b, ...(label ? { label } : {}) })
        if (link[1] === '<') links.push({ from: b, to: a })
      }
    from = to
  }
  if (!from) return false
  for (const id of seen) {
    const node = nodes.get(id)
    if (node || !found.has(id)) found.set(id, node ?? { text: id })
  }
  edges.push(...links)
  skipped.push(...notes)
  return true
}

/** the outline that draws the graph: its order where that says a link, `links` for the rest */
function outlineOf(
  found: ReadonlyMap<string, Parsed>,
  edges: readonly Edge[],
  skipped: string[],
): DiagramNode[] {
  const out = new Map([...found.keys()].map((id) => [id, [] as Edge[]]))
  const reached = new Set<string>()
  for (const e of edges) {
    out.get(e.from)!.push(e)
    reached.add(e.to)
  }
  const nodes: DiagramNode[] = []
  const placed = new Set<string>()
  /** where ways that are being placed come together: the run they left goes on there */
  const held = new Set<string>()
  const free = (id: string) => !placed.has(id) && !held.has(id)
  const waysOf = (id: string) => out.get(id)!.map((e) => e.to)

  /** where the ways out of a node come together again: most of them, and soon */
  const meeting = (id: string): string | undefined => {
    const count = new Map<string, number>()
    for (const way of waysOf(id)) {
      const seen = new Set([way])
      for (const n of seen) {
        if (!free(n)) continue
        count.set(n, (count.get(n) ?? 0) + 1)
        for (const next of waysOf(n)) seen.add(next)
      }
    }
    let best: string | undefined
    for (const [n, c] of count) if (c > (best ? count.get(best)! : 1)) best = n
    return best
  }

  const [first] = found.keys()
  const later: string[] = []
  const run = (start: string, level: number, branch: boolean): void => {
    let id: string | undefined = start
    // what follows a branch's first node is below it
    for (let at = level; id && free(id); at = branch ? level + 1 : level) {
      const { text, round, decision } = found.get(id)!
      const ways = waysOf(id)
      const kind = decision
        ? 'decision'
        : round && (!reached.has(id) || (id === first && ways.length))
          ? 'start'
          : round && !ways.length
            ? 'end'
            : undefined
      nodes.push({ id, text, level: at, ...(kind ? { kind } : {}) })
      placed.add(id)
      if (ways.length < 2) {
        id = ways.find(free)
        continue
      }
      const below = branch ? level + 1 : level
      const meet = meeting(id)
      const waiting = later.length
      if (meet) held.add(meet)
      // a step has no branches: where its ways go, one after the other
      for (const way of ways)
        if (free(way)) {
          if (kind !== 'decision') run(way, below, false)
          else if (at < 28) run(way, at + 1, true)
          else later.push(way)
        }
      // a decision that is itself a branch has only its answers below it: the rest goes after them
      const only = kind === 'decision' && branch && at === level
      if (kind === 'decision' && !only)
        while (later.length > waiting) run(later.splice(waiting, 1)[0]!, below, false)
      if (meet) held.delete(meet)
      if (only && meet) later.push(meet)
      id = only ? undefined : meet
    }
  }
  const starts = [...found.keys()].filter((id) => !reached.has(id))
  for (const id of [...starts, ...found.keys()]) {
    run(id, 0, false)
    while (later.length) run(later.shift()!, 0, false)
  }
  return linked(nodes, out, skipped)
}

/** gives each node whose links are not those its place draws its own */
function linked(
  nodes: DiagramNode[],
  out: ReadonlyMap<string, Edge[]>,
  skipped: string[],
): DiagramNode[] {
  const own = new Set<string>()
  for (;;) {
    const flows = flowsOf(nodes).map((f) => ({
      from: nodes[f.from]!.id,
      to: nodes[f.to]!.id,
      labelled: f.labelled,
    }))
    const wrong = nodes.filter((node) => {
      if (own.has(node.id)) return false
      const drawn = flows.filter((f) => f.from === node.id)
      const wanted = out.get(node.id)!
      return (
        drawn.length !== wanted.length ||
        wanted.some((e) => !drawn.some((f) => f.to === e.to && (f.labelled || !e.label)))
      )
    })
    if (!wrong.length) {
      for (const { from, to, labelled } of flows) {
        const label = labelled && out.get(from)!.find((e) => e.to === to)?.label
        if (label) nodes.find((n) => n.id === to)!.label = label
      }
      return nodes
    }
    for (const node of wrong) {
      own.add(node.id)
      const wanted = out.get(node.id)!
      const i = nodes.indexOf(node)
      const below = new Set(
        nodes
          .slice(i + 1, subtreeEnd(nodes, i))
          .filter((n) => n.level === node.level + 1)
          .map((n) => n.id),
      )
      if (!wanted.length) node.kind = 'end'
      // a decision with one answer also goes on to the node after it
      else if (node.kind === 'decision' && wanted.length < 2) delete node.kind
      const links = wanted.filter(
        (e) => !(below.has(e.to) && flows.some((f) => f.from === node.id && f.to === e.to)),
      )
      for (const e of links.splice(MAX_NODE_LINKS)) skipped.push(`${e.from} --> ${e.to}`)
      if (links.length)
        node.links = links.map(({ to, label }) => ({ to, ...(label ? { label } : {}) }))
    }
  }
}

const ESCAPES: Record<string, string> = {
  '#': '#35;',
  '"': '#quot;',
  '<': '#lt;',
  '>': '#gt;',
  '&': '#amp;',
  '\\': '#92;',
  '`': '#96;',
}
const quoted = (text: string) =>
  `"${
    text
      .replace(/[#"<>&\\`]/g, (c) => ESCAPES[c]!)
      .replace(/\n/g, '<br>')
      .trim() || ' '
  }"`

/** a mind map or a flowchart as Mermaid text, collapsed branches open */
export function mermaidText({ layout, nodes }: Diagram): string {
  const ids = new Map(nodes.map((n) => [n.id, n.id.replace(/\W/g, '_')]))
  if (!isFlowchart(layout)) {
    // a later top-level node is drawn as a main branch: Mermaid has one root
    let down = 1
    const rows = nodes.map((n, i) => {
      if (i && !n.level) down = 2
      return `${'  '.repeat(n.level + down)}${ids.get(n.id)}[${quoted(n.text)}]`
    })
    return ['mindmap', ...rows].join('\n')
  }
  const rows = nodes.map(({ id, text, kind }) => {
    const [open, close] =
      kind === 'decision'
        ? ['{', '}']
        : kind === 'start' || kind === 'end'
          ? ['([', '])']
          : ['[', ']']
    return `  ${ids.get(id)}${open}${quoted(text)}${close}`
  })
  const link = (from: string, to: string, label?: string) =>
    `  ${ids.get(from)} -->${label ? `|${quoted(label)}|` : ''} ${ids.get(to)}`
  return [
    `flowchart ${layout === 'flowchart-right' ? 'LR' : 'TD'}`,
    ...rows,
    ...flowsOf(nodes).map((f) => {
      const to = nodes[f.to]!
      return link(nodes[f.from]!.id, to.id, f.labelled ? to.label : undefined)
    }),
    ...nodes.flatMap((n) => (n.links ?? []).map((l) => link(n.id, l.to, l.label))),
  ].join('\n')
}
