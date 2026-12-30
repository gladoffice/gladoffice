// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// What a run of keep-with-next paragraphs needs to stay together (docs/spec/docs-word-fidelity.md 4)
import type { BlockBox } from '../pagination-types'
import { blockNotes, heightOf, leastOf, lineNotes, ownHeight, rowNotes, type Note } from './notes'

// a forced break inside the paragraph overrides keepNext/keepLines (Word
// turns the page there regardless), so such blocks take plain placement
export const innerBroken = (b: BlockBox) =>
  (b.innerBreaks?.length ?? 0) > 0 || (b.innerColBreaks?.length ?? 0) > 0

/** The chain that begins at `first`, and what the block it keeps with has to bring along. */
export function chainDemand(
  blocks: BlockBox[],
  first: number,
  forcesPage: (section: number) => boolean,
  freshColH: (notes: boolean) => number,
) {
  let chainEnd = first
  while (chainEnd < blocks.length - 1 && blocks[chainEnd].keepNext) chainEnd++

  // a pageBreakBefore inside the chain truncates it (highest priority); so
  // does a forced section start: a keepNext on the previous section's last
  // paragraph cannot pull the next section back onto its page (Word)
  const forcedSectStart = (k: number) => {
    const sec = blocks[k]?.section ?? 0
    return k > 0 && sec !== (blocks[k - 1].section ?? sec) && forcesPage(sec)
  }
  let chainH = 0
  const kept: Note[] = []
  let lastIdx = chainEnd - 1
  for (let k = first; k < chainEnd; k++) {
    if (k > first && (blocks[k].breakBefore || innerBroken(blocks[k]) || forcedSectStart(k))) {
      lastIdx = k - 1
      break
    }
    const own = blockNotes(blocks[k], k)
    chainH += blocks[k].height - heightOf(own)
    kept.push(...own)
    // a trailing w:br ends the chain too: Word turns the page there
    if (blocks[k].breakAfter) {
      lastIdx = k
      break
    }
  }
  const anchorIdx = lastIdx + 1
  const anchorBlock = blocks[anchorIdx]
  // one that breaks the page itself is handled independently
  const anchorHasBreak =
    (anchorBlock?.breakBefore ?? false) ||
    forcedSectStart(anchorIdx) ||
    !!blocks[lastIdx].breakAfter

  // anchor demand: the chain keeps only with the anchor's first line (first 2
  // with widow control on — Word's orphan minimum); the anchor is not part of
  // the atomic unit and flows normally after the chain. Exceptions: keepLines
  // anchors follow whole; table anchors count their first row (Word keeps the
  // heading with the table head, not the whole table)
  let anchorNeedH = 0
  let anchorNotesPx = 0
  if (!anchorHasBreak && anchorBlock) {
    const aLines = anchorBlock.lineBoxes
    if (anchorBlock.tableRows?.length) {
      anchorNeedH = ownHeight(anchorBlock.tableRows[0])
      anchorNotesPx = leastOf(rowNotes(anchorBlock, anchorIdx, anchorBlock.tableRows)[0])
    } else if (anchorBlock.oversizeLineH !== undefined) {
      // an oversized anchor clips to whatever remains below the chain, so it
      // demands the rest of a fresh column: the chain pushes and the pair
      // shares the page (Word keeps the heading above the clipped picture).
      // The 0.5 keeps chainH + need inside the raw <= freshColH guard below.
      anchorNeedH = Math.max(freshColH(kept.length > 0) - heightOf(kept) - chainH - 0.5, 0)
    } else if (anchorBlock.keepLines || !aLines?.length) {
      // a whole anchor (single-line ones' space after can spill) brings its notes
      const own = blockNotes(anchorBlock, anchorIdx)
      anchorNeedH = anchorBlock.height - heightOf(own) - (anchorBlock.spaceAfterPx ?? 0)
      anchorNotesPx = leastOf(own)
    } else {
      // _placeParaBlock's minimum: two lines, or all of a three-line paragraph,
      // whose 2 + 1 split widow control turns into a whole move
      const need = anchorBlock.widowControl === false ? 1 : aLines.length <= 3 ? aLines.length : 2
      anchorNeedH = anchorBlock.spaceBeforePx ?? 0
      // the notes those lines reference come along: without them the anchor fitted
      // here, then turned the page for its note and left the heading alone at the foot
      for (const line of aLines.slice(0, need)) anchorNeedH += line.height
      const marked = lineNotes(blockNotes(anchorBlock, anchorIdx), aLines)
      const own = marked.slice(0, need).flatMap((notes) => notes ?? [])
      const last = marked[need - 1]
      anchorNotesPx = heightOf(own) - heightOf(last) + leastOf(last)
    }
  }
  return {
    chainEnd,
    lastIdx,
    chainH,
    kept,
    tailLead: blocks[lastIdx].lineLeadPx ?? 0,
    anchorNeedH,
    anchorNotesPx,
    anchorBlock,
  }
}
