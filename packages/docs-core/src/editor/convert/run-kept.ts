// SPDX-License-Identifier: Apache-2.0
// What a run carries only to be written back: the editor neither shows nor edits it, so it
// travels as one `kept` attribute of the run's node or mark (docs/spec/docs-source-roundtrip.md).
import type { Run } from '@gladoffice/docx-engine'

const KEPT = {
  /** the invisible fields and range ends in an index entry's slot (`xeTerm`) */
  marker: [
    'taInstr',
    'taRuns',
    'tcInstr',
    'linkBegin',
    'linkEnd',
    'rangeMark',
    'fldLock',
    'instrField',
    'fldXml',
    'fldBookmarkText',
    'fldFormat',
  ],
  field: ['fldLock', 'fldBookmarkText'],
  noteRef: ['rawRPr', 'noteRef', 'noteMark'],
  math: ['math'],
  /** a MathType equation number: a protected field drawn as its cached label */
  label: ['mathTypeFieldXml'],
} as const satisfies Record<string, readonly (keyof Run)[]>

const LINK = ['anchor', 'history', 'targetFrame', 'docLocation'] as const

function pick<T extends object, K extends keyof T>(from: T, keys: readonly K[]): Pick<T, K> | null {
  const held = keys.filter((key) => from[key] !== undefined).map((key) => [key, from[key]])
  return held.length ? (Object.fromEntries(held) as Pick<T, K>) : null
}

type Attrs = Record<string, unknown> | undefined

/** the `kept` attribute of a run's node or mark; none when there is nothing to keep */
export function keptOf(run: Run, kind: keyof typeof KEPT): { kept?: Partial<Run> } {
  const kept = pick(run, KEPT[kind])
  return kept ? { kept } : {}
}

export const keptRun = (attrs: Attrs): Partial<Run> =>
  attrs?.kept && typeof attrs.kept === 'object' ? (attrs.kept as Partial<Run>) : {}

export function keptOfLink(link: NonNullable<Run['link']>): {
  kept?: Partial<NonNullable<Run['link']>>
} {
  const kept = pick(link, LINK)
  return kept ? { kept } : {}
}

export const keptLink = (attrs: Attrs): Partial<NonNullable<Run['link']>> =>
  attrs?.kept && typeof attrs.kept === 'object'
    ? (attrs.kept as Partial<NonNullable<Run['link']>>)
    : {}

/** what tells two runs' kept fields apart, for the merging and the dirty check */
export function keptKey(run: Run): unknown[] {
  return [
    ...[...KEPT.marker, ...KEPT.label, 'fldBookmarkText' as const].map((key) => run[key] ?? null),
    run.link ? LINK.map((key) => run.link?.[key] ?? null) : null,
    run.eqLayout ?? null,
  ]
}

/** The schema's `kept` attribute: never from pasted HTML, never rendered. */
export const KEPT_ATTR = { default: null as unknown, parseHTML: () => null, rendered: false }
