// SPDX-License-Identifier: Apache-2.0
// Inline content controls on the read side; run-markup.ts writes them back.
import type { Run } from '../types'
import { findChild, serializeXNode, type XNode } from '../xml-utils'
import type { InlineSdt } from './model'

const ONE_PARAGRAPH =
  /<w(?:15)?:dataBinding[\s/>]|<w:(?:text|date|dropDownList|comboBox|picture)[\s/>]|<w14:checkbox[\s/>]|<w15:repeatingSection[\s/>]/

export const isRepeatingItem = (sdtPr: string) => sdtPr.includes('<w15:repeatingSectionItem')

/** a control with these w:sdtPr takes the paragraphs Enter makes in it, as in Word: a plain text
 *  one cannot hold them, and the value a control is bound to is one paragraph's */
export const holdsParagraphs = (sdtPr: string) =>
  isRepeatingItem(sdtPr) || !ONE_PARAGRAPH.test(sdtPr)

/** gives `held`, the runs of the control `node`, that control; a run of an inner control
 * carries the inner one, whose outermost `parent` this becomes */
export function holdInControl(node: XNode, held: Run[], keys: { next: number }): void {
  const pr = findChild(node, 'w:sdtPr')
  const endPr = findChild(node, 'w:sdtEndPr')
  const control: InlineSdt = {
    key: keys.next++,
    pr: pr ? serializeXNode(pr) : '',
    ...(endPr ? { endPr: serializeXNode(endPr) } : {}),
    text: held.map((run) => run.text).join(''),
  }
  for (const run of held) {
    let top = run.sdt
    while (top?.parent) top = top.parent
    if (!top) run.sdt = control
    else if (top !== control) top.parent = control
  }
}
