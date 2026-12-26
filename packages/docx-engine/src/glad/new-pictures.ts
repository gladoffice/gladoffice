// SPDX-License-Identifier: Apache-2.0
// Pictures the editor put into runs, cells, headers and footers, or gave new bytes: each takes
// a placeholder token, whose bytes the save lands as a media part (SaveOptions.newPictures).
import {
  applyImageWrap,
  generateTableModelXml,
  inlinePictureDrawingXml,
  patchTextboxParas,
  type TextboxParasPatchSet,
  NEW_PICTURE_SVG_SUFFIX,
  NEW_PICTURE_TOKEN_PREFIX,
} from '../generate'
import { retargetImageBlip, type SaveBlock, type SaveOptions } from '../patch'
import type { HeaderFooter, NewImage, Run, TableModel } from '../types'
import { onPicture } from './picture-runs'

type SaveBlockXml = Extract<SaveBlock, { kind: 'xml' }>
/** `sourcePart`: a media part of the document itself, which the save's landMedia reuses */
type Bytes = Pick<NewImage, 'base64' | 'mime' | 'svgBase64' | 'sourcePart'>
type Pictures = Record<string, Bytes>

const STAND_IN = '<glad:picture '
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

/** above the numbers the engine and the editors give tokens of their own */
const FIRST_TOKEN = 3_000_000

function tokens(pictures: Pictures) {
  let next = FIRST_TOKEN
  const take = ({ base64, mime, svgBase64, sourcePart }: Bytes): string => {
    const token = `${NEW_PICTURE_TOKEN_PREFIX}${next++}`
    pictures[token] = { base64, mime, svgBase64, ...(sourcePart ? { sourcePart } : {}) }
    return token
  }
  const svgOf = (token: string, image: Bytes) =>
    image.svgBase64 ? token + NEW_PICTURE_SVG_SUFFIX : undefined
  const retarget = (xml: string, image: Bytes): string => {
    const token = take(image)
    return retargetImageBlip(xml, token, svgOf(token, image))
  }
  const drawing = (image: NewImage): string => {
    const token = take(image)
    const xml = inlinePictureDrawingXml({
      ...image,
      rId: token,
      svgRId: svgOf(token, image),
      docPrId: token,
    })
    if (!image.wrap) return xml
    const held = applyImageWrap(`<w:p><w:r>${xml}</w:r></w:p>`, image.wrap, image.posOffsetEmu)
    return held.slice('<w:p><w:r>'.length, -'</w:r></w:p>'.length)
  }
  const inRuns = (runs: Run[]): Run[] =>
    runs.map((run) => {
      const image = run.image?.newImage
      if (!run.image || !image) return run
      // a replaced run picture keeps its drawing; only the blip points at the new bytes
      const xml = run.image.xml ? retarget(run.image.xml, image) : drawing(image)
      return { ...run, image: { ...run.image, xml, newImage: undefined } }
    })
  return { retarget, drawing, inRuns }
}

function inHeaderFooter(hf: HeaderFooter): HeaderFooter {
  if (!hf.paras?.some((p) => p.runs.some((r) => r.image?.newImage))) return hf
  const newPictures: Pictures = { ...hf.newPictures }
  const { inRuns } = tokens(newPictures)
  return { ...hf, paras: hf.paras.map((p) => ({ ...p, runs: inRuns(p.runs) })), newPictures }
}

const HF_OPTIONS = [
  'header',
  'footer',
  'headerFirst',
  'footerFirst',
  'headerEven',
  'footerEven',
] as const

/** the save's blocks and options as the engine writes them, every new picture a token */
export function placeNewPictures(
  blocks: readonly EditorSaveBlock[],
  options: SaveOptions,
): { finalBlocks: SaveBlock[]; options: SaveOptions } {
  const newPictures: Pictures = { ...options.newPictures }
  const { retarget, drawing, inRuns } = tokens(newPictures)
  const finalBlocks = blocks.map((fb): SaveBlock => {
    if (fb.kind === 'generated')
      return fb.block.runs.some((r) => r.image?.newImage)
        ? { ...fb, block: { ...fb.block, runs: inRuns(fb.block.runs) } }
        : fb
    if (fb.kind !== 'xml') return fb
    const {
      replaceImage,
      retarget: drawings,
      ...block
    } = fb as Extract<EditorSaveBlock, { retarget?: unknown }>
    let { xml } = block
    if (replaceImage) xml = onPicture(xml, replaceImage.rId, (run) => retarget(run, replaceImage))
    for (const { xml: old, image } of drawings ?? []) {
      const next = old.startsWith(STAND_IN) ? drawing(image) : retarget(old, image)
      // a text box and its VML twin share a new drawing
      xml = xml[xml.includes('<w:txbxContent') ? 'replaceAll' : 'replace'](old, () => next)
    }
    return { ...block, xml }
  })
  const out: SaveOptions = { ...options }
  if (Object.keys(newPictures).length) out.newPictures = newPictures
  for (const key of HF_OPTIONS) if (options[key]) out[key] = inHeaderFooter(options[key])
  if (options.sectionHf)
    out.sectionHf = options.sectionHf.map((edit) => ({ ...edit, hf: inHeaderFooter(edit.hf) }))
  return { finalBlocks, options: out }
}
