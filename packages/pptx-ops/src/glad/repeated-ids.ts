// SPDX-License-Identifier: Apache-2.0
// A file may give several shapes of a slide one id. An op that took the first of them would
// change another shape than the one meant, so every op refuses such an id (ops.ts).
import {
  elementCNvPrId,
  elementDurableId,
  groupChildDurableId,
  matchesElementRef,
  type SlideElement,
} from '@gladoffice/pptx-engine'
import { GuidedError, type Op, type OpContext, resolveSlide } from '../ops/registry'

/** the fields that name an element, or a list of them; any other may hold a text that looks like one */
const NAMES_ELEMENT =
  /^(?:el|els|ids|from|to|group|elementId|targetId|sourceId|triggerId|groupId|triggerGroupId)$/

/** Every durable id in an op's fields; the ids of a reading (`el_3`) are never repeated */
const idsIn = (value: unknown, names = false): string[] =>
  typeof value === 'string'
    ? names
      ? (value.match(/^e_[0-9a-f]+$/) ?? [])
      : []
    : Array.isArray(value)
      ? value.flatMap((v) => idsIn(v, names))
      : value && typeof value === 'object' && !ArrayBuffer.isView(value)
        ? Object.entries(value).flatMap(([key, v]) => idsIn(v, NAMES_ELEMENT.test(key)))
        : []

const members = (group: SlideElement): SlideElement[] =>
  group.type === 'group' ? group.children.flatMap((c) => [c, ...members(c)]) : []

export function refuseRepeatedIds({ group, ...rest }: Op, ctx: OpContext): void {
  const fields = rest as Op
  let top: SlideElement[]
  try {
    top = resolveSlide(ctx, fields, { allowPart: true }).slide.elements
  } catch {
    // no slide, or one that is not there: the op itself says so where it needs one
    return
  }
  const one = (id: string, found: SlideElement[]) => {
    if (found.length < 2) return
    const each = found.map((x) => `${x.id} (${elementCNvPrId(x)}) "${x.name ?? ''}"`)
    throw new GuidedError(
      `the id "${id}" names ${found.length} elements: [${each.join(', ')}]. Target one of them by an id only it has.`,
    )
  }
  const matching = (id: string) => top.filter((x) => matchesElementRef(x, id))
  for (const id of idsIn(group, true)) one(id, matching(id))
  const grp = group ? matching(String(group))[0] : undefined
  for (const id of idsIn(fields))
    one(
      id,
      grp
        ? members(grp).filter(
            (c) => groupChildDurableId(grp, c) === id || elementDurableId(c) === id,
          )
        : matching(id),
    )
}
