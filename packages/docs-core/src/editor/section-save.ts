// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  applySectionStartType,
  firstElement,
  injectIntoSectPr,
  type Block,
  type EditorSaveBlock as SaveBlock,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import type { SavePlan } from './convert'
import { hfSaveOptions, withStrips, type HfSectionState } from './hf-sections'
import type { SectionInText } from './sections-in-text'

interface SectPrRewrite {
  /** the parsed sectPr fragment as it sits in the block's original bytes */
  from: string
  to: string
  originalXml: string
}

/**
 * Write edited section settings into the save block that carries each
 * section-break paragraph. An untouched paragraph is emitted from its original
 * bytes; one whose text was edited is regenerated and keeps the old sectPr in
 * rawPPr, or in sectPr once restyled; an editor-built fragment keeps it in its xml. All must pick up
 * the new sectPr or the file silently keeps the old page setup.
 */
export function applySectPrRewrites(
  saveBlocks: SaveBlock[],
  indexByDocx: Map<number, number>,
  rewrites: Map<number, SectPrRewrite>,
): SaveBlock[] {
  if (rewrites.size === 0) return saveBlocks
  const docxAt = new Map<number, number>()
  for (const [docxIndex, at] of indexByDocx) docxAt.set(at, docxIndex)
  return saveBlocks.map((fb, at) => {
    const docxIndex =
      fb.kind === 'original'
        ? fb.docxIndex
        : fb.kind === 'xml'
          ? (fb.docxIndex ?? docxAt.get(at))
          : docxAt.get(at)
    if (docxIndex === undefined) return fb
    const rw = rewrites.get(docxIndex)
    if (!rw) return fb
    if (fb.kind === 'original') {
      return {
        kind: 'xml',
        xml: rw.originalXml.replace(rw.from, () => rw.to),
        docxIndex,
        ...(fb.revision ? { revision: fb.revision } : {}),
      }
    }
    if (fb.kind === 'generated' && fb.block.rawPPr?.includes(rw.from)) {
      return {
        ...fb,
        block: { ...fb.block, rawPPr: fb.block.rawPPr.replace(rw.from, () => rw.to) },
      }
    }
    if (fb.kind === 'generated' && fb.block.sectPr === rw.from)
      return { ...fb, block: { ...fb.block, sectPr: rw.to } }
    if (fb.kind === 'xml' && fb.xml.includes(rw.from)) {
      return { ...fb, xml: fb.xml.replace(rw.from, () => rw.to) }
    }
    return fb
  })
}

/**
 * The save blocks with the sections' properties, and the options of their headers and footers,
 * for the app and the CLI. A new break's block gets the number that names its section, which no
 * element of the file has; `xmlOf` gives the properties of a section of the opened file.
 */
export function saveSections(
  list: readonly SectionInText[],
  hf: Omit<HfSectionState, 'sections'>,
  plan: Pick<SavePlan, 'saveBlocks' | 'saveBlockIndexByDocx'>,
  blocks: readonly Block[],
  xmlOf: (section: SectionInText) => string,
): { saveBlocks: SaveBlock[]; options: Partial<SaveOptions> } {
  const refs = new Map<number, string>()
  const sections = list.map(({ info }) => info)
  const options = hfSaveOptions(withStrips({ ...hf, sections }), refs)
  const starting = (xml: string, { start }: SectionInText) =>
    start ? applySectionStartType(xml, start) : xml
  const rewrites = new Map<number, SectPrRewrite>()
  for (const section of list.slice(0, -1)) {
    const { pendingBreak, lastBlockIndex } = section.info
    const originalXml = blocks.find((b) => b.docxIndex === lastBlockIndex)?.originalXml
    if (pendingBreak || !originalXml) continue
    const from = firstElement(originalXml, 'w:sectPr')
    const to = starting(xmlOf(section), section)
    if (to !== from) rewrites.set(lastBlockIndex, { from, to, originalXml })
  }
  const opened = new Set(plan.saveBlockIndexByDocx.values())
  const made = list.filter(({ info }) => info.pendingBreak)
  const saveBlocks = applySectPrRewrites(plan.saveBlocks, plan.saveBlockIndexByDocx, rewrites).map(
    (block, at) => {
      if (block.kind !== 'xml' || opened.has(at) || !block.xml.includes('<w:sectPr')) return block
      const section = made.shift()
      if (!section) return block
      const { lastBlockIndex: docxIndex, sectPrXml } = section.info
      const to = injectIntoSectPr(starting(sectPrXml, section), refs.get(docxIndex) ?? '')
      const xml = block.xml.replace(firstElement(block.xml, 'w:sectPr'), () => to)
      return { ...block, xml, docxIndex }
    },
  )
  const last = list.at(-1)
  return {
    saveBlocks,
    options: {
      ...options,
      sectionStartType: last?.start,
      ...(last?.restoredRefs && { trailingSectPr: xmlOf(last) }),
    },
  }
}
