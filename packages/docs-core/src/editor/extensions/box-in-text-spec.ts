// SPDX-License-Identifier: Apache-2.0
// A text box among its paragraph's words, drawn from the run that holds it
// (docs/spec/docs-page-pieces.md, Words beside an anchored text box).
import type { TextboxDisplay } from '@gladoffice/docx-engine'
import type { Node as PmNode } from '@tiptap/pm/model'
import { t } from '../../i18n/locale'
import { shapeWrapOf } from '../floating-z-order'
import { NOT_EXPORTED } from '../not-exported'
import { renderTextboxSpec } from '../protected-render'
import type { DomSpec } from './block-attrs'
import { EMU_PER_PX } from './pictures'
import { PAGE_BAND_FLOAT_CSS, sideWrappedBoxSpec, textboxBandTop } from './protected-box-spec'
import { moveHandleSpec } from './protected-spec'

export function boxInTextSpec({ attrs }: PmNode): DomSpec {
  const [box] = attrs.textboxes as [TextboxDisplay]
  const wrap = shapeWrapOf(box)
  const kind = box.wrapSide
    ? 'side'
    : wrap === 'topBottom'
      ? 'band'
      : box.floating
        ? 'over'
        : 'line'
  const x = (box.offsetXEmu ?? 0) / EMU_PER_PX
  const y = kind === 'band' ? textboxBandTop(box) : (box.offsetYEmu ?? 0) / EMU_PER_PX
  const look: Record<string, string> = {
    class: `doc-box-in-text doc-box-in-text--${kind}`,
    contenteditable: 'false',
  }
  // the band stays at its offset: it never moves to another page (Known limit)
  if (kind === 'band')
    look.style = `--tblp-dy:${y.toFixed(1)}px;--band-x:${x.toFixed(1)}px;${PAGE_BAND_FLOAT_CSS}`
  const move = moveHandleSpec(t('editorMoveTextbox'))
  const resize: DomSpec = [
    'span',
    { class: 'box-resize-handle', contenteditable: 'false', ...NOT_EXPORTED },
  ]
  if (kind === 'side') {
    const [tag, side, drawn] = sideWrappedBoxSpec(box, true)
    return ['span', look, [tag, side, move, drawn, resize]]
  }
  if (kind !== 'line') {
    const at = (left: number, top: number) => `left:${left.toFixed(1)}px;top:${top.toFixed(1)}px`
    Object.assign(move[1], { style: at(x - 14, y - 14) })
    Object.assign(resize[1], {
      style: at(x + (box.widthPx ?? 0) - 6, y + (box.heightPx ?? 0) - 6),
    })
  }
  return ['span', look, move, renderTextboxSpec(box), resize]
}
