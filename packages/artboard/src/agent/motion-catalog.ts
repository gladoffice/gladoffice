// SPDX-License-Identifier: Apache-2.0
/**
 * The Animate panel's catalogue as the design ops see it (docs/spec/agent-editors.md, Motion
 * catalogue): the effect, trigger, transition and camera names the op schemas take and the
 * `guide effects` topic, all read from animation/catalogue.ts so the agent, the CLI and MCP
 * offer what the panel offers and nothing is copied by hand.
 */
import { OpError, type GuideTopic } from '@gladoffice/platform/op-catalog'
import { FEATURE_LIVING } from '@gladoffice/platform/features'
import {
  CAMERA_ROWS,
  CATEGORY_TRIGGERS,
  EFFECT_ROWS,
  TRANSITION_ROWS,
  camerasFor,
  categoriesOf,
  effectRow,
  transitionsFor,
  triggersOf,
  type CatalogueRow,
  type Trigger,
} from '../animation/catalogue'
import { motionCategory, type MotionCategory } from '../animation/motion-category'
import type { ParamSpec } from '../animation/catalogue-types'
import type { AnimationEffect, ArtboardDocument, PageCamera, TransitionEffect } from '../types'

const ids = <T extends string>(rows: readonly CatalogueRow[]) =>
  rows.map((r) => r.id) as [T, ...T[]]

/** every element effect the panel lists (Living Photo only with its switch on) */
export const EFFECT_NAMES = ids<AnimationEffect>(
  EFFECT_ROWS.filter((r) => FEATURE_LIVING || r.id !== 'living-photo'),
)
export const TRANSITION_NAMES = ['none', ...ids<TransitionEffect>(TRANSITION_ROWS)] as [
  'none' | TransitionEffect,
  ...('none' | TransitionEffect)[],
]
export const CAMERA_NAMES = ids<PageCamera['move']>(CAMERA_ROWS)
export const TRIGGER_NAMES = [...new Set(Object.values(CATEGORY_TRIGGERS).flat())] as [
  Trigger,
  ...Trigger[],
]

/** what the document is for, as the panel reads it without a template (print-first: design) */
export function categoryOf(doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>) {
  const c = motionCategory(doc)
  return c === 'print' ? 'design' : c
}

/** the triggers an effect plays with, as the panel's picker offers them */
export const effectTriggers = (effect: string): readonly Trigger[] => {
  const row = effectRow(effect)
  return row ? triggersOf(row) : ['auto', 'click']
}

/**
 * The trigger a step gets: the one asked for, else `fallback` when the effect takes it, else
 * the effect's first (a loop effect loops). Refuses a trigger the effect or the document
 * cannot play; auto and click stay open everywhere, as before the catalogue (a video plays
 * a click step as an automatic one).
 */
export function checkedTrigger(
  doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>,
  effect: string,
  asked: Trigger | undefined,
  fallback: Trigger,
): Trigger {
  const allowed = effectTriggers(effect)
  const trigger = asked ?? (allowed.includes(fallback) ? fallback : allowed[0]!)
  if (!allowed.includes(trigger))
    throw new OpError(`${effect} plays with trigger ${allowed.join(' or ')}, not ${trigger}`)
  if (trigger === 'auto' || trigger === 'click') return trigger
  const category = categoryOf(doc)
  if (!CATEGORY_TRIGGERS[category].includes(trigger))
    throw new OpError(
      `trigger ${trigger} is not offered in a ${category} (${CATEGORY_TRIGGERS[category].join(', ')})`,
    )
  const row = effectRow(effect)
  if (row && !categoriesOf(row).includes(category))
    throw new OpError(`${effect} is not offered in a ${category}`)
  return trigger
}

/** refuses a transition or camera move the panel does not offer for this document */
export function checkPageMotion(
  doc: Pick<ArtboardDocument, 'kind' | 'pages' | 'width' | 'height'>,
  what: 'transition' | 'camera',
  name: string,
): void {
  const category = categoryOf(doc)
  const offered = (what === 'transition' ? transitionsFor(category) : camerasFor(category)).map(
    (r) => r.id,
  )
  if (!offered.includes(name))
    throw new OpError(
      offered.length
        ? `${what} ${name} is not offered in a ${category}; offered: ${offered.join(', ')}`
        : `a ${category} has no ${what}s`,
    )
}

function paramText(r: CatalogueRow): string {
  return (r.params ?? []).map((p) => (p.text ? `${textOf(p)} (text boxes)` : textOf(p))).join('; ')
}

function textOf(p: ParamSpec): string {
  // the panel shows value × scale in its unit (stop: ms shown as s), the op takes the value
  if (p.control === 'range')
    return `${p.key} ${p.min}-${p.max}${p.unit ? (p.scale ? ` (×${p.scale} = ${p.unit})` : ` ${p.unit}`) : ''}`
  if (p.control === 'choice') return `${p.key} ${p.options.map((o) => o.value).join('|')}`
  if (p.control === 'toggle') return `${p.key} true|false`
  return `${p.key} (${p.control})`
}

function line(r: CatalogueRow, triggers: boolean, categories: readonly MotionCategory[]): string {
  const params = paramText(r)
  return [
    `- ${r.id}: ${r.description}`,
    triggers ? ` Triggers: ${triggersOf(r).join(', ')}.` : '',
    ` For: ${categories.join(', ')}.`,
    r.only ? ` Only on: ${r.only.join(', ')}.` : '',
    params ? ` params: ${params}.` : '',
  ].join('')
}

function catalogueText(): string {
  const groups = new Map<string, CatalogueRow[]>()
  for (const r of EFFECT_ROWS.filter((r) => EFFECT_NAMES.includes(r.id as AnimationEffect)))
    groups.set(r.group, [...(groups.get(r.group) ?? []), r])
  const out = [
    'Every effect, transition and camera move of the Animate panel, by group. addAnimation and setAnimation take the effect ids; setTransition the transitions; setCamera the camera moves.',
    `Triggers by document: ${Object.entries(CATEGORY_TRIGGERS)
      .filter(([c]) => c !== 'print')
      .map(([c, t]) => `${c} ${t.join(', ')}`)
      .join(
        '; ',
      )}. auto: with the page (a website: as it scrolls into view); click: on the next click; loop: plays the whole periods that fit in 5 s (one to three), or until its stop; hover: while the pointer is over it (websites, apps); scroll: follows the page's scroll (websites). Without a trigger a step takes auto (click for an element's later steps) when the effect plays with it, else the effect's own.`,
    'For: the documents that offer it (presentation, website, app, video, design). params: its settings by name, as numbers (ms, px, or a share where the range is 0-1), one of the values, or true|false; guide animation has the longer notes.',
  ]
  for (const [group, rows] of groups) {
    out.push('', `${group}:`)
    for (const r of rows) out.push(line(r, true, categoriesOf(r)))
  }
  out.push('', 'transitions (setTransition; params as setTransition params):')
  for (const r of TRANSITION_ROWS) out.push(line(r, false, categoriesOf(r)))
  out.push('', 'camera moves (setCamera; its params are fields of the op):')
  for (const r of CAMERA_ROWS) out.push(line(r, false, categoriesOf(r)))
  return out.join('\n')
}

/** `guide effects`: the catalogue's rows, generated */
export const EFFECTS_TOPIC: GuideTopic = {
  name: 'effects',
  summary: 'every effect, trigger, transition and camera move',
  text: catalogueText,
}
