// SPDX-License-Identifier: Apache-2.0
// Pictures the editor put into runs, cells, headers and footers, or gave new bytes: each takes
// a placeholder token, whose bytes the save lands as a media part (SaveOptions.newPictures).
import {
  applyImageWrap,
  inlinePictureDrawingXml,
  NEW_PICTURE_SVG_SUFFIX,
  NEW_PICTURE_TOKEN_PREFIX,
} from '../generate'
import { retargetImageBlip, type SaveBlock, type SaveOptions } from '../patch'
import type { HeaderFooter, NewImage, Run } from '../types'
import { newPictureStandIn, type EditorSaveBlock } from './picture-blocks'
import { onPicture } from './picture-runs'

/** `sourcePart`: a media part of the document itself, which the save's landMedia reuses */
type Bytes = Pick<NewImage, 'base64' | 'mime' | 'svgBase64' | 'sourcePart'>
type Pictures = Record<string, Bytes>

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
  const inStandIns = (xml: string, drawings: Run[]): string =>
    // a text box and its VML twin share a new drawing
    inRuns(drawings).reduce(
      (out, { image }, i) => out.replaceAll(newPictureStandIn(i), () => image!.xml),
      xml,
    )
  const inRuns = (runs: Run[]): Run[] =>
    runs.map((run) => {
      const image = run.image?.newImage
      if (run.image?.retarget)
        return {
          ...run,
          image: { ...run.image, xml: inStandIns(run.image.xml, run.image.retarget) },
        }
      if (!run.image || !image) return run
      // a replaced run picture keeps its drawing; only the blip points at the new bytes
      const xml = run.image.xml ? retarget(run.image.xml, image) : drawing(image)
      return { ...run, image: { ...run.image, xml, newImage: undefined } }
    })
  return { retarget, inRuns, inStandIns }
}

const fresh = (r: Run) => r.image?.newImage ?? r.image?.retarget

function inHeaderFooter(hf: HeaderFooter): HeaderFooter {
  if (!hf.paras?.some((p) => p.runs.some(fresh) || p.anchors?.some(fresh))) return hf
  const newPictures: Pictures = { ...hf.newPictures }
  const { inRuns } = tokens(newPictures)
  const paras = hf.paras.map((p) => ({
    ...p,
    runs: inRuns(p.runs),
    anchors: p.anchors && inRuns(p.anchors),
  }))
  return { ...hf, paras, newPictures }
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
  const { retarget, inRuns, inStandIns } = tokens(newPictures)
  const finalBlocks = blocks.map((fb): SaveBlock => {
    if (fb.kind === 'generated')
      return fb.block.runs.some(fresh)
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
    if (drawings) xml = inStandIns(xml, drawings)
    return { ...block, xml }
  })
  const out: SaveOptions = { ...options }
  if (Object.keys(newPictures).length) out.newPictures = newPictures
  for (const key of HF_OPTIONS) if (options[key]) out[key] = inHeaderFooter(options[key])
  if (options.sectionHf)
    out.sectionHf = options.sectionHf.map((edit) => ({ ...edit, hf: inHeaderFooter(edit.hf) }))
  return { finalBlocks, options: out }
}
