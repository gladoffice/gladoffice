// SPDX-License-Identifier: Apache-2.0
// A diagram's outline as text and back (docs/spec/diagrams.md, Outline text).
import { readMermaid, type MermaidText } from './mermaid'
import {
  DiagramOpError,
  isFlowchart,
  MAX_DIAGRAM_LEVEL,
  MAX_DIAGRAM_NODES,
  nextNodeId,
  tidyLinks,
  type Diagram,
  type DiagramLayout,
  type DiagramNode,
} from './model'

/** the text's rules, for the agents' tool texts */
export const OUTLINE_SYNTAX =
  'one line a node, two spaces a level; in a flowchart (Start) and (End), {Decision} or a line ending in ?, whose children are its branches, [Yes] before the text labels the link into it, " -> Text" after it links to the node with that text, also back; or Mermaid flowchart or mindmap text, which sets the layout too'

/** a list's mark, which an outline copied from elsewhere may have; alone it is an empty node */
const BULLET = /^[-*•](?:\s+|$)/
const QUESTION = /[?？؟]$/
const oneLine = (text: string) => text.replace(/\n/g, '\\n')
const lines = (text: string) => text.replace(/\\n/g, '\n')

/** a node's line without its indent */
function lineOf(node: DiagramNode, nodes: readonly DiagramNode[], flow: boolean): string {
  const text = oneLine(node.text)
  if (!flow) return text
  const shown =
    node.kind === 'decision'
      ? QUESTION.test(text)
        ? text
        : `{${text}}`
      : node.kind === 'start' || node.kind === 'end'
        ? `(${text})`
        : text
  const links = (node.links ?? []).map((l) => {
    const to = nodes.find((n) => n.id === l.to)
    return ` -> ${l.label ? `[${oneLine(l.label)}] ` : ''}${oneLine(to?.text ?? '')}`
  })
  return `${node.label ? `[${oneLine(node.label)}] ` : ''}${shown}${links.join('')}`
}

export function outlineText({ layout, nodes }: Diagram): string {
  const flow = isFlowchart(layout)
  return nodes
    .map((n) => {
      const line = lineOf(n, nodes, flow)
      return '  '.repeat(n.level) + (!line.trim() ? '-' : BULLET.test(line) ? `- ${line}` : line)
    })
    .join('\n')
}

/** a leading `[Label] ` and the rest */
const labelled = (s: string): [string | undefined, string] => {
  const m = /^\[([^\]]+)\]\s*(.*)$/s.exec(s)
  return m ? [m[1]!.trim() || undefined, m[2]!] : [undefined, s]
}

/** a line's node; `targets` are the links it names by text */
function parseLine(line: string, first: boolean) {
  const [head, ...links] = line.split(/\s+->\s+/)
  const [label, shown] = labelled(head!.trim())
  const round = /^\((.*)\)$/s.exec(shown)
  const curly = /^\{(.*)\}$/s.exec(shown)
  const kind = round
    ? first
      ? 'start'
      : 'end'
    : curly || QUESTION.test(shown)
      ? 'decision'
      : undefined
  return {
    node: {
      text: lines((round ?? curly)?.[1] ?? shown),
      ...(kind ? { kind } : {}),
      ...(label ? { label: lines(label) } : {}),
    } as Pick<DiagramNode, 'text' | 'kind' | 'label'>,
    targets: links.map((l) => {
      const [name, text] = labelled(l.trim())
      return { text: lines(text), label: name && lines(name), raw: l }
    }),
  }
}

/**
 * The diagram `text` says. Lines are matched with `previous` in order, so an unchanged line keeps
 * its node whole and a changed one its id and picture (the look on the page goes by the id).
 * More lines than a diagram holds are refused, never cut off. Mermaid text brings its own layout.
 */
export function diagramFromText(layout: DiagramLayout, text: string, previous?: Diagram): Diagram {
  const mermaid = readMermaid(text)
  if (mermaid) return fromMermaid(mermaid, previous?.nodes ?? [])
  const flow = isFlowchart(layout)
  const rows = text
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => ({
      indent: /^\s*/.exec(l)![0].replace(/\t/g, '  ').length,
      line: l.trim().replace(BULLET, ''),
    }))
  if (rows.length > MAX_DIAGRAM_NODES)
    throw new DiagramOpError(`a diagram holds at most ${MAX_DIAGRAM_NODES} nodes`)
  if (!rows.length) rows.push({ indent: 0, line: '' })

  const old = previous?.nodes ?? []
  const oldLines = old.map((n) => lineOf(n, old, flow).trim())
  const keeps = matched(
    oldLines,
    rows.map((r) => r.line),
  )
  const nodes: DiagramNode[] = []
  const named: { from: number; targets: ReturnType<typeof parseLine>['targets'] }[] = []
  // deeper than the line above is its child, however wide the indent
  const open: number[] = []
  let next = Number(nextNodeId(old).slice(1))
  rows.forEach(({ indent, line }, i) => {
    while (open.length && open.at(-1)! >= indent) open.pop()
    const level = Math.min(open.length, MAX_DIAGRAM_LEVEL)
    open.push(indent)
    const was = old[keeps[i]!]
    if (was && oldLines[keeps[i]!] === line) return void nodes.push({ ...was, level })
    // a mind map's text says nothing of kinds, labels and links: they stay for a flowchart
    if (!flow)
      return void nodes.push({ ...(was ?? { id: `n${next++}` }), text: lines(line), level })
    const { node, targets } = parseLine(line, i === 0)
    if (targets.length) named.push({ from: i, targets })
    nodes.push({
      id: was?.id ?? `n${next++}`,
      level,
      ...node,
      ...(was?.picture ? { picture: was.picture } : {}),
      ...(was?.collapsed ? { collapsed: true as const } : {}),
    })
  })
  for (const { from, targets } of named) {
    const node = nodes[from]!
    for (const t of targets) {
      const to = nodes.find((n) => n.text === t.text)
      if (to) (node.links ??= []).push({ to: to.id, ...(t.label ? { label: t.label } : {}) })
      else node.text += ` -> ${lines(t.raw)}`
    }
  }
  tidyLinks(nodes)
  return { layout, nodes }
}

/** what Mermaid text says that a diagram does not hold; none for an outline of ours */
export const notUnderstood = (text: string): string[] => [
  ...new Set(readMermaid(text)?.skipped ?? []),
]

/** the nodes keep the id and picture of the old one with their id, else with their text */
function fromMermaid({ layout, nodes: read }: MermaidText, old: readonly DiagramNode[]): Diagram {
  if (!read.length) throw new DiagramOpError('the Mermaid text has no node')
  if (read.length > MAX_DIAGRAM_NODES)
    throw new DiagramOpError(`a diagram holds at most ${MAX_DIAGRAM_NODES} nodes`)
  const was = new Map<DiagramNode, DiagramNode>()
  const left = new Set(old)
  for (const key of ['id', 'text'] as const)
    for (const n of read) {
      const same = was.has(n) ? undefined : [...left].find((o) => o[key] === n[key])
      if (!same) continue
      was.set(n, same)
      left.delete(same)
    }
  let next = Number(nextNodeId(old).slice(1))
  // a mindmap may name two nodes alike
  const fresh = read.map((n) => was.get(n)?.id ?? `n${next++}`)
  const ids = new Map(read.map((n, i) => [n.id, fresh[i]!]))
  const nodes = read.map((n, i): DiagramNode => {
    const kept = was.get(n)
    return {
      ...n,
      id: fresh[i]!,
      level: Math.min(n.level, MAX_DIAGRAM_LEVEL),
      ...(kept?.picture ? { picture: kept.picture } : {}),
      ...(kept?.collapsed ? { collapsed: kept.collapsed } : {}),
      ...(n.links ? { links: n.links.map((l) => ({ ...l, to: ids.get(l.to)! })) } : {}),
    }
  })
  tidyLinks(nodes)
  return { layout, nodes }
}

/** for each new line the old one it is: unchanged lines, also moved ones, then the rest in order */
function matched(old: readonly string[], now: readonly string[]): (number | undefined)[] {
  // the longest common run of lines (at most 500 × 500)
  const best = Array.from({ length: old.length + 1 }, () => new Uint16Array(now.length + 1))
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = now.length - 1; j >= 0; j--)
      best[i]![j] =
        old[i] === now[j] ? best[i + 1]![j + 1]! + 1 : Math.max(best[i + 1]![j]!, best[i]![j + 1]!)
  const out: (number | undefined)[] = now.map(() => undefined)
  let [i, j] = [0, 0]
  while (i < old.length && j < now.length) {
    if (old[i] === now[j]) out[j++] = i++
    else if (best[i + 1]![j]! >= best[i]![j + 1]!) i++
    else j++
  }
  const inPlace = out.slice()
  const taken = new Set(out)
  const take = (a: number, k: number) => {
    out[a] = k
    taken.add(k)
  }
  now.forEach((line, a) => {
    if (out[a] !== undefined) return
    const k = old.findIndex((l, n) => l === line && !taken.has(n))
    if (k >= 0) take(a, k)
  })
  // between two lines in place the nth changed one takes the nth old one left there
  let from = 0
  for (let a = 0; a < now.length; a++) {
    if (inPlace[a] !== undefined) from = inPlace[a]! + 1
    if (out[a] !== undefined) continue
    const until = inPlace.slice(a).find((k) => k !== undefined) ?? old.length
    while (taken.has(from)) from++
    if (from < until) take(a, from)
  }
  return out
}
