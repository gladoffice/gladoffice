// SPDX-License-Identifier: Apache-2.0
// Save blocks with new pictures in them. The editor loads these to open, so nothing here imports
// the writer (patch.ts), which takes the pictures out of the blocks (new-pictures.ts).
import { generateTableModelXml, patchTextboxParas, type TextboxParasPatchSet } from '../generate'
import type { SaveBlock } from '../patch'
import type { NewImage, TableModel } from '../types'

type SaveBlockXml = Extract<SaveBlock, { kind: 'xml' }>

export const STAND_IN = '<glad:picture '
/** what stands for the drawing of the `n`th new picture of a table or text box, until `retarget` draws it */
const newPictureStandIn = (n: number) => `${STAND_IN}n="${n}"/>`

/** a save block as an editor hands it over: upstream's, and blocks with new pictures in them */
export type EditorSaveBlock =
  | SaveBlock
  | (Omit<SaveBlockXml, 'replaceImage'> & {
      /** `rId`: the picture replaced (the block's imageRId), else the paragraph's first */
      replaceImage?: SaveBlockXml['replaceImage'] & { rId?: string }
      /** run pictures of a table or text box that are new or were given new bytes: each drawing, found by its
       * exact XML, points at its new media part; for a stand-in one is made */
      retarget?: { xml: string; image: NewImage }[]
    })

/** gives each picture new to a table a stand-in for its drawing, which the save puts in its place */
export function standInPictures(table: TableModel, next = { n: 0 }): void {
  for (const cell of table.rows.flat()) {
    for (const { image } of (cell.richParas ?? cell.typedOver ?? []).flatMap(({ runs }) => runs))
      if (image?.newImage && !image.xml) image.xml = newPictureStandIn(next.n++)
    for (const nested of cell.nestedTables ?? []) standInPictures(nested, next)
  }
}

/** a table's new and replaced run pictures: their drawings as written, and the new bytes */
function retargetedPictures(table: TableModel): { xml: string; image: NewImage }[] {
  return table.rows.flatMap((row) =>
    row.flatMap((cell) => [
      ...(cell.richParas ?? cell.typedOver ?? []).flatMap((paragraph) =>
        paragraph.runs.flatMap((run) =>
          run.image?.xml && run.image.newImage
            ? [{ xml: run.image.xml, image: run.image.newImage }]
            : [],
        ),
      ),
      ...(cell.nestedTables ?? []).flatMap(retargetedPictures),
    ]),
  )
}

/** a table save block's `retarget`, when the table has new or replaced run pictures */
export function retargetOf(table: TableModel) {
  const retarget = retargetedPictures(table)
  return retarget.length ? { retarget } : {}
}

export function textboxBlock(xml: string, patches: TextboxParasPatchSet | null): EditorSaveBlock {
  if (!patches) return { kind: 'xml', xml }
  const retarget: { xml: string; image: NewImage }[] = []
  const { byIndex = [], inject = [] } = patches
  for (const para of [...byIndex.flat(), ...inject.flatMap((b) => b.paras)]) {
    if (!para) continue
    for (const run of para.runs) {
      if (!run.image?.newImage) continue
      const xml = run.image.xml || newPictureStandIn(retarget.length)
      retarget.push({ xml, image: run.image.newImage })
      run.image = { ...run.image, xml }
    }
  }
  return { kind: 'xml', xml: patchTextboxParas(xml, patches), retarget }
}

/** a new table as a save block, its new pictures with it */
export function tableBlock(table: TableModel): EditorSaveBlock {
  standInPictures(table)
  return { kind: 'xml', xml: generateTableModelXml(table), ...retargetOf(table) }
}
