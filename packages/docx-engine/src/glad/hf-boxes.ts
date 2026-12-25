// SPDX-License-Identifier: Apache-2.0
// Text boxes of a header or footer part as the strip edits them
// (docs/spec/docs-source-roundtrip.md, Save fidelity).
import type { TextboxParaPatch } from '../generate'
import { PAGE_MARK, TOTAL_PAGES_MARK, type HfParagraph } from '../types'

function hfBoxesByIndex(paras: HfParagraph[]): Map<number, HfParagraph[]> {
  const boxes = new Map<number, HfParagraph[]>()
  for (const para of paras) {
    if (para.txbxIndex === undefined) continue
    const group = boxes.get(para.txbxIndex)
    if (group) group.push(para)
    else boxes.set(para.txbxIndex, [para])
  }
  return boxes
}

export function hfTextboxPatches(
  edited: HfParagraph[],
  original: HfParagraph[],
): Array<Array<TextboxParaPatch | null> | undefined> | null {
  const originals = hfBoxesByIndex(original)
  const byIndex: Array<Array<TextboxParaPatch | null> | undefined> = []
  for (const [index, paras] of hfBoxesByIndex(edited)) {
    const before = originals.get(index)
    if (!before) return null
    if (before[0]!.locked) continue
    const patches = paras.map((p, i) => {
      if (
        p.align === before[i]?.align &&
        JSON.stringify(p.runs) === JSON.stringify(before[i]?.runs)
      )
        return null
      const runs = p.runs.flatMap((run) => {
        if (!run.text.includes(PAGE_MARK) && !run.text.includes(TOTAL_PAGES_MARK)) return [run]
        return run.text
          .split(/([\uE000\uE001])/)
          .filter(Boolean)
          .map((text) => {
            if (text === PAGE_MARK || text === TOTAL_PAGES_MARK) {
              return { ...run, text: '1', instrField: text === PAGE_MARK ? 'PAGE' : 'NUMPAGES' }
            }
            return { ...run, text }
          })
      })
      return { runs, ...(p.align !== before[i]?.align ? { align: p.align ?? null } : {}) }
    })
    if (patches.length !== before.length || patches.some(Boolean)) byIndex[index] = patches
  }
  return byIndex
}
