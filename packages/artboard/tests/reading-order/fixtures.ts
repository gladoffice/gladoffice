// SPDX-License-Identifier: Apache-2.0
// The hand-labelled template pages of fixtures/ (docs/spec/ai.md, Reading order) as
// pages pageRoles reads: each labelled slot one text box with its role, in the
// template's element order, at the box its order is taken from (a card's box for a card).
import type { ElementRole } from '../../src/roles'
import type { Page } from '../../src/types'
import { createText } from '../../src/utils/factory'

export interface ReadingOrderLabel {
  template: string
  page: number
  /** the kind of layout within the family (alternating-timeline, two-column-list…) */
  layout: string
  /** the rule reads this page wrong (docs/spec/ai.md, Reading order, lists why) */
  miss?: boolean
  /** the template's page size */
  size: [number, number]
  /** role → its slots in the template's element order, boxes as [x, y, width, height] */
  slots: Record<string, { id: string; box: [number, number, number, number] }[]>
  /** role → the slot ids in the order a person reads them */
  order: Record<string, string[]>
}

export function readingOrderPage(l: ReadingOrderLabel): Page {
  const elements = Object.entries(l.slots).flatMap(([role, list]) =>
    list.map(({ id, box: [x, y, width, height] }) => ({
      ...createText({ role: role as ElementRole, text: id, x, y, width, height }),
      id,
    })),
  )
  // element order across roles follows the labels' own order within each role; the roles
  // are read one queue at a time, so how they interleave does not matter
  return { id: `${l.template}-${l.page}`, background: '#ffffff', elements }
}
