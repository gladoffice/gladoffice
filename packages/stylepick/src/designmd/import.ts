// SPDX-License-Identifier: Apache-2.0
/**
 * Importing a DESIGN.md into a Design, Slides or Website & App document (docs/spec/
 * stylepick.md 8.1): its colour, fonts and shapes as design items, applied with `applyItems`
 * in one change, and recorded with their values in `doc.design.imported` so the file carries
 * them and later item changes still know them.
 */
import type { ArtboardDocument, CanvasElement } from '@gladoffice/artboard/model'
import { designOf, type ImportedItem } from '../engine/design'
import { applyItems, type ItemChoice, type ItemValues } from '../engine/items'
import { styleRoleOf } from '../engine/roles'
import { parseDesignMd } from './parse'
import { colourOption, fontOption, optionId, shapeValues } from './theme'

export interface DesignMdReport {
  /** the system's name, from the file's first heading */
  name?: string
  /** what changed, in order */
  applied: ('colours' | 'fonts' | 'corners')[]
  /** families the file names that we do not serve, and the family kept */
  missing: { family: string; kept: string }[]
  /** the file's text colour failed 4.5:1 on its ground and was moved */
  contrastFixed: boolean
}

export interface DesignMdOptions {
  /** the served family of that name (case and spacing ignored), else undefined */
  has: (family: string) => string | undefined
  /** the values of the document's recorded options, where the host could read them */
  current?: Partial<ItemValues>
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

/** the family most of the document's text of a style role uses */
function usedFamily(doc: ArtboardDocument, role: 'heading' | 'body'): string | undefined {
  const n = new Map<string, number>()
  for (const page of doc.pages)
    for (const el of flat(page.elements))
      if (el.type === 'text' && styleRoleOf(el) === role && el.fontFamily)
        n.set(el.fontFamily, (n.get(el.fontFamily) ?? 0) + el.text.length + 1)
  return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0]
}

/**
 * The document in the DESIGN.md's colours, fonts and corners, with what was applied.
 * Throws `DesignMdError('no-tokens')` for a file without colour tokens.
 */
export function importDesignMd(
  doc: ArtboardDocument,
  markdown: string,
  options: DesignMdOptions,
): { doc: ArtboardDocument; refit: string[]; reicon: string[]; report: DesignMdReport } {
  const theme = parseDesignMd(markdown)
  const record = designOf(doc)
  // recorded imported options count as current, the host's reads first
  const own = Object.fromEntries(
    Object.entries(record.imported ?? {})
      .filter(([item, o]) => o && record.items[item as keyof typeof record.items] === o.id)
      .map(([item, o]) => [item, o!.values]),
  ) as Partial<ItemValues>
  const current: Partial<ItemValues> = { ...own, ...options.current }

  const colour = colourOption(theme)
  const fonts = fontOption(theme, options.has, {
    ...(current.fonts ? { values: current.fonts } : {}),
    ...Object.fromEntries(
      (['heading', 'body'] as const).flatMap((r) => {
        const f = usedFamily(doc, r)
        return f ? [[r, f]] : []
      }),
    ),
  })
  const shapes = shapeValues(theme, current.shapes)
  const choice: ItemChoice = {
    colour: { id: colour.id, values: colour.values },
    ...(fonts.option ? { fonts: { id: fonts.option.id, values: fonts.option.values } } : {}),
    ...(shapes ? { shapes: { id: optionId(shapes), values: shapes } } : {}),
  }
  const { colour: previous, ...others } = current
  const rest = Object.fromEntries(
    Object.entries(others).filter(([item]) => !(item in choice)),
  ) as Partial<Omit<ItemValues, 'colour'>>
  const applied = applyItems(doc, choice, {
    ...(previous ? { previousColour: previous } : {}),
    ...(Object.keys(rest).length ? { current: rest } : {}),
  })
  const imported: Partial<Record<'colour' | 'fonts' | 'shapes', ImportedItem>> = {
    ...applied.doc.design!.imported,
  }
  for (const item of ['colour', 'fonts', 'shapes'] as const) {
    const c = choice[item]
    if (c) imported[item] = { id: c.id, values: c.values }
  }
  applied.doc.design = { ...applied.doc.design!, imported }
  return {
    ...applied,
    report: {
      ...(theme.name ? { name: theme.name } : {}),
      applied: [
        'colours',
        ...(fonts.option ? (['fonts'] as const) : []),
        ...(shapes ? (['corners'] as const) : []),
      ],
      missing: fonts.missing,
      contrastFixed: colour.contrastFixed,
    },
  }
}
