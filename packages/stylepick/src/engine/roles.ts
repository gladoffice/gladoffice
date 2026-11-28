// SPDX-License-Identifier: Apache-2.0
/** Element role → style role, font slot, weight and colour (docs/spec/stylepick.md 5.8.1). */
import type { CanvasElement, DecoKind, ElementRole } from '@gladoffice/artboard/model'
import type { ColourRole } from '../items/types'

export type StyleRole =
  'heading' | 'body' | 'quote' | 'number' | 'label' | 'button' | 'frame' | 'icon' | 'chart'
/** `on-accent`: ground or text, whichever contrasts more with primary */
export type ColourSlot = ColourRole | 'on-accent'
export interface RoleRule {
  style: StyleRole | null
  /** `accent`: the accent face with its weight; without one, the heading face with its weight */
  font?: 'heading' | 'body' | 'accent'
  /** `item`: the slot's weight; `kept`: `fontWeight` is never written */
  weight?: 'item' | 'kept'
  colour?: ColourSlot
}

const text = (
  style: StyleRole,
  font: RoleRule['font'],
  weight: RoleRule['weight'],
  colour: ColourSlot,
): RoleRule => ({ style, font, weight, colour })
const heading = text('heading', 'heading', 'item', 'text')
const body = text('body', 'body', 'kept', 'text')
const small = text('body', 'body', 'kept', 'muted')
const label = text('label', 'body', 'kept', 'text')
const quietLabel = text('label', 'body', 'kept', 'muted')
const none: RoleRule = { style: null }

export const ROLE_TABLE: Record<ElementRole, RoleRule> = {
  title: heading,
  heading,
  brand: heading,
  subtitle: text('heading', 'heading', 'kept', 'muted'),
  name: text('heading', 'heading', 'kept', 'text'),
  eyebrow: text('heading', 'body', 'kept', 'primary'),
  body,
  list: body,
  contact: body,
  location: body,
  nav: body,
  caption: small,
  attribution: small,
  footer: small,
  'role-title': small,
  blank: small,
  legal: small,
  author: label,
  tag: label,
  lead: text('body', 'body', 'kept', 'text'),
  quote: text('quote', 'accent', 'item', 'text'),
  stat: text('number', 'heading', 'item', 'primary'),
  label,
  date: label,
  time: label,
  price: label,
  'stat-label': quietLabel,
  'page-number': quietLabel,
  cta: text('button', 'body', 'kept', 'on-accent'),
  picture: { style: 'frame' },
  icon: { style: 'icon' },
  chart: { style: 'chart' },
  table: { style: 'chart' },
  logo: none,
  video: none,
  qr: none,
  collection: none,
  item: none,
  section: none,
}

const PLACEHOLDER: Record<string, ElementRole> = {
  title: 'title',
  subtitle: 'subtitle',
  heading: 'heading',
  heading2: 'heading',
  body: 'body',
  body2: 'body',
}
const FOOTER: Record<string, ElementRole> = { number: 'page-number', date: 'date', text: 'footer' }

/** The element's role, else its placeholder's, else its footer box's. */
function roleOf(el: CanvasElement): ElementRole | undefined {
  if (el.role) return el.role
  if (el.type !== 'text') return undefined
  return (el.placeholder && PLACEHOLDER[el.placeholder]) || (el.footer && FOOTER[el.footer])
}

export function roleRuleOf(el: CanvasElement): RoleRule | null {
  const role = roleOf(el)
  return role ? ROLE_TABLE[role] : null
}

export function styleRoleOf(el: CanvasElement): StyleRole | DecoKind | null {
  const rule = roleRuleOf(el)
  if (rule) return rule.style
  return el.deco ?? null
}
