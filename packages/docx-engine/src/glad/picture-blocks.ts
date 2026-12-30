// SPDX-License-Identifier: Apache-2.0
// Save blocks with new pictures in them. The editor loads these to open, so nothing here imports
// the writer (patch.ts), which takes the pictures out of the blocks (new-pictures.ts).
import { patchTextboxParas, type TextboxParasPatchSet } from '../generate'
import type { SaveBlock } from '../patch'
import type { Run, TableModel } from '../types'

type SaveBlockXml = Extract<SaveBlock, { kind: 'xml' }>

/** what stands for the drawing of the `n`th new picture of a table or text box, until `retarget` draws it */
export const newPictureStandIn = (n: number) => `<glad:picture n="${n}"/>`

/** a save block as an editor hands it over: upstream's, and blocks with new pictures in them */
export type EditorSaveBlock =
  | SaveBlock
  | (Omit<SaveBlockXml, 'replaceImage'> & {
      /** `rId`: the picture replaced (the block's imageRId), else the paragraph's first */
      replaceImage?: SaveBlockXml['replaceImage'] & { rId?: string }
      /** new and replaced pictures in stand-in order, with their original drawings */
      retarget?: Run[]
    })

function standInRuns(runs: Run[], retarget: Run[]) {
  for (const [i, run] of runs.entries()) {
    if (!run.image?.newImage) continue
    const xml = newPictureStandIn(retarget.length)
    retarget.push(run)
    runs[i] = { ...run, image: { ...run.image, xml } }
  }
}

/** a table's new and replaced run pictures: their drawings as written, and the new bytes */
export function standInPictures(table: TableModel, retarget: Run[] = []) {
  for (const cell of table.rows.flat()) {
    for (const para of cell.richParas ?? cell.typedOver ?? []) standInRuns(para.runs, retarget)
    for (const nested of cell.nestedTables ?? []) standInPictures(nested, retarget)
  }
  return retarget
}

export function textboxBlock(xml: string, patches: TextboxParasPatchSet | null): EditorSaveBlock {
  if (!patches) return { kind: 'xml', xml }
  const retarget: Run[] = []
  const { byIndex = [], inject = [] } = patches
  for (const para of [...byIndex.flat(), ...inject.flatMap((b) => b.paras)])
    if (para) standInRuns(para.runs, retarget)
  return { kind: 'xml', xml: patchTextboxParas(xml, patches), retarget }
}
