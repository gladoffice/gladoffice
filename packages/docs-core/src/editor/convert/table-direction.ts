// SPDX-License-Identifier: Apache-2.0
// The right-to-left direction the paragraphs of a table take from their styles, which no editor
// node holds.
import type { Block, rtlByStyle, TableModel } from '@gladoffice/docx-engine'

export type RtlByStyle = ReturnType<typeof rtlByStyle>

/** `model` with the direction its paragraphs were read with */
export function asDirected(model: TableModel, { table }: Block): TableModel {
  model.rows.forEach((row, r) =>
    row.forEach((cell, c) =>
      cell.richParas?.forEach((paragraph, p) => {
        if (table?.rows[r]?.[c]?.richParas?.[p]?.bidiInherited) paragraph.bidiInherited = true
      }),
    ),
  )
  return model
}

/** `model` with the direction the styles its paragraphs have now give */
export function asStyled(model: TableModel, isRtl?: RtlByStyle): TableModel {
  for (const { richParas = [] } of model.rows.flat())
    for (const paragraph of richParas)
      if (isRtl?.(paragraph.styleId, paragraph.list)) paragraph.bidiInherited = true
  return model
}
