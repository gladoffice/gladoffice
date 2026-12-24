// SPDX-License-Identifier: Apache-2.0
// Pictures the editor put into runs, cells, headers and footers, or gave new bytes: each takes
// a placeholder token, whose bytes the save lands as a media part (SaveOptions.newPictures).
import {
  applyImageWrap,
  generateTableModelXml,
  inlinePictureDrawingXml,
  NEW_PICTURE_SVG_SUFFIX,
  NEW_PICTURE_TOKEN_PREFIX,
} from '../generate'
import { retargetImageBlip, type SaveBlock, type SaveOptions } from '../patch'
import type { HeaderFooter, NewImage, Run, SdtShell, TableModel } from '../types'
import { onPicture } from './picture-runs'

type SaveBlockXml = Extract<SaveBlock, { kind: 'xml' }>
/** `sourcePart`: a media part of the document itself, which the save's landMedia reuses */
type Bytes = Pick<NewImage, 'base64' | 'mime' | 'svgBase64' | 'sourcePart'>
type Pictures = Record<string, Bytes>

/** a save block as an editor hands it over: upstream's, and tables with new pictures in them */
export type EditorSaveBlock =
  | SaveBlock
  | (Omit<SaveBlockXml, 'replaceImage'> & {
      /** `rId`: the picture replaced (the block's imageRId), else the paragraph's first */
      replaceImage?: SaveBlockXml['replaceImage'] & { rId?: string }
      /** run pictures given new bytes (a table cell's, written by the cell patch): each
       * drawing, found by its exact XML, points at its new media part */
      retarget?: { xml: string; image: NewImage }[]
    })
  | {
      kind: 'table'
      table: TableModel
      originalXml?: string
      docxIndex?: number
      sdtShell?: SdtShell
      revision?: SaveBlock['revision']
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
  const inTable = (table: TableModel): TableModel => ({
    ...table,
    rows: table.rows.map((row) =>
      row.map((cell) => ({
        ...cell,
        richParas: cell.richParas?.map((paragraph) => ({
          ...paragraph,
          runs: inRuns(paragraph.runs),
        })),
        nestedTables: cell.nestedTables?.map(inTable),
      })),
    ),
  })
  return { retarget, inRuns, inTable }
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
  const { retarget, inRuns, inTable } = tokens(newPictures)
  const finalBlocks = blocks.map((fb): SaveBlock => {
    if (fb.kind === 'generated')
      return fb.block.runs.some((r) => r.image?.newImage)
        ? { ...fb, block: { ...fb.block, runs: inRuns(fb.block.runs) } }
        : fb
    if (fb.kind === 'table') {
      const { docxIndex, revision, sdtShell: shell } = fb
      const xml = generateTableModelXml(inTable(fb.table), fb.originalXml)
      return {
        kind: 'xml',
        xml: shell ? shell.openXml + xml + shell.closeXml : xml,
        docxIndex,
        ...(revision ? { revision } : {}),
      }
    }
    if (fb.kind !== 'xml') return fb
    const {
      replaceImage,
      retarget: drawings,
      ...block
    } = fb as Extract<EditorSaveBlock, { retarget?: unknown }>
    let { xml } = block
    if (replaceImage) xml = onPicture(xml, replaceImage.rId, (run) => retarget(run, replaceImage))
    for (const { xml: old, image } of drawings ?? [])
      xml = xml.replace(old, () => retarget(old, image))
    return { ...block, xml }
  })
  const out: SaveOptions = { ...options }
  if (Object.keys(newPictures).length) out.newPictures = newPictures
  for (const key of HF_OPTIONS) if (options[key]) out[key] = inHeaderFooter(options[key])
  if (options.sectionHf)
    out.sectionHf = options.sectionHf.map((edit) => ({ ...edit, hf: inHeaderFooter(edit.hf) }))
  return { finalBlocks, options: out }
}
