// SPDX-License-Identifier: Apache-2.0
// The UI sweep's report (docs/testing/ui-sweep.md, Output): findings deduplicated across
// states, then REPORT.md. Pure: tools/tests/ui-sweep.test.mjs imports it under Node.

const findingTypes = [
  'open-failed',
  'console-error',
  'click-failed',
  'low-contrast',
  'clipped-text',
  'off-viewport',
  'native-control',
] as const
export type FindingType = (typeof findingTypes)[number]

export interface Finding {
  /** the editor kind, or `shell` for the page around the editor */
  kind: string
  type: FindingType
  /** the element (tag, classes, text) or the message */
  target: string
  /** what is wrong, in numbers where there are some */
  detail: string
  /** a qualifier: `ellipsis` (intended clipping), `invisible` … */
  note?: string
  /** the text of the first element seen; not part of the identity */
  example?: string
  /** numbers that differ between states (sizes, positions); not part of the identity */
  measure?: string
  /** the state it was seen in: `<scheme>-<width>-<n>-<slug>` */
  state: string
  /** the state's screenshot, relative to the output folder */
  screenshot?: string
}

export interface Grouped extends Omit<Finding, 'state' | 'screenshot'> {
  count: number
  states: string[]
  screenshot?: string
  /** why it is intended (e2e/sweep/allow.ts), if it is */
  allowed?: string
}

/** how one kind's sweep went */
export interface KindStats {
  states: number
  clicks: number
  denied: number
  ms: number
  /** why it stopped early, if it did */
  stopped?: string
}

/**
 * whether a select, range or number field keeps the browser's own look; a number field drawn
 * as a text field has the shared form look (packages/ui/src/form-controls.css), without spin
 * buttons
 */
export const keepsNativeLook = (control: string, appearance: string): boolean =>
  !!appearance && appearance !== 'none' && !(control === 'number' && appearance === 'textfield')

const key = (f: Pick<Finding, 'kind' | 'type' | 'target' | 'detail' | 'note'>) =>
  [f.kind, f.type, f.target, f.detail, f.note ?? ''].join('\u0000')

/** identical findings in several states become one, counted, with the first screenshot */
export function dedupe(findings: Finding[]): Grouped[] {
  const groups = new Map<string, Grouped>()
  for (const finding of findings) {
    const id = key(finding)
    const group = groups.get(id)
    if (group) {
      group.count++
      if (!group.states.includes(finding.state)) group.states.push(finding.state)
      group.screenshot ??= finding.screenshot
      continue
    }
    const { state, screenshot, ...rest } = finding
    groups.set(id, { ...rest, count: 1, states: [state], screenshot })
  }
  return [...groups.values()].sort(
    (a, b) =>
      a.kind.localeCompare(b.kind) ||
      findingTypes.indexOf(a.type) - findingTypes.indexOf(b.type) ||
      b.count - a.count ||
      a.target.localeCompare(b.target),
  )
}

/** a file-name part: lower case, ASCII letters and digits, dashes, at most 40 characters */
export function slug(text: string): string {
  return (
    text
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .replace(/-+$/, '') || 'state'
  )
}

const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim()
const code = (text: string) => '`' + cell(text).replace(/`/g, "'") + '`'

interface ReportMeta {
  date: string
  url: string
  project: string
  stats: Record<string, KindStats>
}

const ellipsis = (g: Grouped) => !g.allowed && g.type === 'clipped-text' && g.note === 'ellipsis'
const intended = (g: Grouped) => !!g.allowed || ellipsis(g)

function item(g: Grouped): string {
  const note = g.note && !intended(g) ? ` _(${cell(g.note)})_` : ''
  const measure = g.measure ? ` [${cell(g.measure)}]` : ''
  const example =
    g.example && !g.target.includes(`"${g.example}"`) ? ` e.g. "${cell(g.example)}"` : ''
  const states = g.states.slice(0, 3).join(', ') + (g.states.length > 3 ? ', …' : '')
  const shot = g.screenshot ? ` [screenshot](${encodeURI(g.screenshot)})` : ''
  const reason = g.allowed ? ` — ${cell(g.allowed)}` : ''
  return `- ${code(g.target)}${example}: ${cell(g.detail)}${measure}${note} ×${g.count} (${states})${shot}${reason}`
}

/** REPORT.md: a kinds × types table, then each kind's findings */
export function renderReport(groups: Grouped[], meta: ReportMeta): string {
  const kinds = [...new Set([...Object.keys(meta.stats), ...groups.map((g) => g.kind)])].sort(
    (a, b) => (a === 'shell' ? -1 : b === 'shell' ? 1 : a.localeCompare(b)),
  )
  const lines = [
    '# UI sweep report',
    '',
    `${meta.date} · ${meta.project} · ${meta.url}`,
    '',
    'Each row counts distinct findings (identical ones in several states are one); see',
    '`docs/testing/ui-sweep.md` for what each type means. Text cut off with an ellipsis is',
    'counted apart (`ellipsis`): most of it is intended. Allow-listed findings',
    '(`e2e/sweep/allow.ts`) are counted apart too (`allowed`), each with its reason.',
    '',
    `| kind | ${findingTypes.join(' | ')} | total | ellipsis | allowed | states | clicks | time |`,
    `| --- | ${findingTypes.map(() => '---:').join(' | ')} | ---: | ---: | ---: | ---: | ---: | ---: |`,
  ]
  for (const kind of kinds) {
    const mine = groups.filter((g) => g.kind === kind && !intended(g))
    const clipped = groups.filter((g) => g.kind === kind && ellipsis(g)).length || ''
    const allowed = groups.filter((g) => g.kind === kind && g.allowed).length || ''
    const stats = meta.stats[kind]
    const counts = findingTypes.map((type) => mine.filter((g) => g.type === type).length || '')
    const time = stats ? `${Math.round(stats.ms / 1000)} s${stats.stopped ? ' ⚠' : ''}` : ''
    lines.push(
      `| [${kind}](#${kind}) | ${counts.join(' | ')} | ${mine.length} | ${clipped} | ${allowed} | ${stats?.states ?? ''} | ${stats?.clicks ?? ''} | ${time} |`,
    )
  }
  for (const kind of kinds) {
    const mine = groups.filter((g) => g.kind === kind && !intended(g))
    const clipped = groups.filter((g) => g.kind === kind && ellipsis(g))
    const allowed = groups.filter((g) => g.kind === kind && g.allowed)
    const stats = meta.stats[kind]
    lines.push('', `## ${kind}`, '')
    if (stats?.stopped) lines.push(`Stopped early: ${stats.stopped}.`, '')
    if (stats) lines.push(`${stats.clicks} clicks, ${stats.denied} controls left alone.`, '')
    if (!mine.length && !clipped.length && !allowed.length) lines.push('No findings.')
    for (const type of findingTypes) {
      const ofType = mine.filter((g) => g.type === type)
      if (!ofType.length) continue
      lines.push(`### ${type} (${ofType.length})`, '', ...ofType.map(item), '')
    }
    for (const [summary, list] of [
      ['clipped with an ellipsis', clipped],
      ['allowed', allowed],
    ] as const)
      if (list.length)
        lines.push(
          `<details><summary>${summary} (${list.length})</summary>`,
          '',
          ...list.map(item),
          '',
          '</details>',
        )
  }
  return lines.join('\n').replace(/\n+$/, '') + '\n'
}
