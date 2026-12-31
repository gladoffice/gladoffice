// SPDX-License-Identifier: Apache-2.0
// The parts of a long session that need no browser (tools/tests/long-session.test.mjs).

/** How many twelfths of the session are over: of its edits or of its time, whichever is further. */
export const twelfth = (done: number, edits: number, elapsed: number, minutes: number): number =>
  Math.floor(12 * Math.max(done / edits, elapsed / (minutes * 60_000)))

/** A text document as lines, one a paragraph. It runs in the page, so it uses nothing from here. */
export function documentLines(editor: HTMLElement): string {
  const lines: string[] = []
  let block: Element | null = null
  let look: string | undefined
  const open = (own: Element) => {
    lines.push(`\n${own.tagName} ${getComputedStyle(own).textAlign}: `)
    block = own
    look = undefined
  }
  // a line under the text is not inherited: it may be on any element around it
  const underlined = (at: Element | null, end: Element): boolean =>
    !!at &&
    at !== end &&
    (getComputedStyle(at).textDecorationLine.includes('underline') ||
      underlined(at.parentElement, end))
  const walk = document.createTreeWalker(editor, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  while (walk.nextNode()) {
    const element = walk.currentNode.nodeType === 1 ? (walk.currentNode as Element) : null
    const at = element ?? walk.currentNode.parentElement!
    // page gaps, list numbers and fields are drawn, not typed
    if (at.closest('[contenteditable]') !== editor) continue
    if (element) {
      // here, not at its text: an empty paragraph has none
      if (element.matches('p, h1, h2, h3, h4, h5, h6')) open(element)
      continue
    }
    const style = getComputedStyle(at)
    const own = at.closest('p, h1, h2, h3, h4, h5, h6, td') ?? editor
    const now = [
      Number(style.fontWeight) > 500 ? 'b' : '',
      style.fontStyle === 'italic' ? 'i' : '',
      underlined(at, own) ? 'u' : '',
    ].join('')
    if (own !== block) open(own)
    if (now !== look) lines.push(`[${now}]`)
    lines.push((walk.currentNode as Text).data)
    look = now
  }
  return lines.join('')
}

/** The cells of a workbook as lines: a function body with `api`, the Univer facade. */
export const CELL_LINES = `return api.getActiveWorkbook().getSheets().map((sheet) => {
    const cells = []
    for (let row = 0; row < 40; row++)
      for (let column = 0; column < 12; column++) {
        const at = sheet.getRange(row, column)
        const [value, formula] = [at.getDisplayValue(), at.getFormula()]
        const style = at.getCellStyleData() || {}
        const look = (style.bl ? 'b' : '') + (style.it ? 'i' : '') + (style.ul && style.ul.s ? 'u' : '')
        if (value !== '' || formula || look) cells.push(at.getA1Notation() + ' ' + look + ' ' + value + ' ' + formula)
      }
    return sheet.getSheetName() + '\\n' + cells.join('\\n')
  }).join('\\n')`

/** Whether a formula of `CELL_LINES` has no value yet. */
export const isWaiting = (cells: string): boolean => /^\S+ [biu]* {2}=/m.test(cells)
