// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  applySectionStartType,
  defaultSectPrXml,
  firstElement,
  readSections,
  sectionFromSectPr,
  type EditorSaveBlock as SaveBlock,
  type SaveOptions,
} from '@gladoffice/docx-engine'
import {
  breakXml,
  sectionAt,
  sectionsInText,
  setNewBreak,
  type SectionInText,
} from '@gladoffice/docs-core/editor/sections-in-text'
import type { OpenDocument } from './docx'

import type { AiPageSetupAccess, AiSectionState } from '@gladoffice/docs-core/ai/page-setup'
import type { SavePlan } from '@gladoffice/docs-core/editor/convert'
import type { HfSectionState } from '@gladoffice/docs-core/editor/hf-sections'

const sectPrOf = (xml: string) => firstElement(xml, 'w:sectPr')
const withSectPr = (xml: string, sectPr: string) => xml.replace(sectPrOf(xml), () => sectPr)

/** The sections of the text; edits to the opened file's wait in `side.sectPr` until the save. */
function sections(doc: OpenDocument): SectionInText[] {
  const { parsed, side } = doc
  const saved = readSections(parsed).map((info) => {
    const { firstBlockIndex: first, lastBlockIndex: last } = info
    const xml = side.sectPr.get(last) ?? (info.sectPrXml || defaultSectPrXml(info.settings))
    return xml === info.sectPrXml ? info : sectionFromSectPr(xml, first, last, parsed)
  })
  return sectionsInText(doc.editor.state.doc, saved, parsed)
}

export function listSections(doc: OpenDocument): AiSectionState[] {
  return sections(doc).map(({ info, first, last }, i) =>
    doc.mods.pageSetup.describeSection(info, i, first, last),
  )
}

/** Sections as the header/footer model keys them: by their ends, as the save's sectionHf does. */
export function hfState(doc: OpenDocument): HfSectionState {
  const { side } = doc
  return {
    sections: sections(doc).map(({ info }) => info),
    edits: side.hfEdits,
    links: side.hfLinks,
    docStrips: side.hfDoc,
    parsed: doc.parsed,
  }
}

function store(doc: OpenDocument, section: SectionInText, xml: string): void {
  if (section.info.pendingBreak) setNewBreak(doc.editor, section, xml)
  else doc.side.sectPr.set(section.info.lastBlockIndex, xml)
}

export function pageSetupAccess(doc: OpenDocument): AiPageSetupAccess {
  const { pageSetup } = doc.mods
  return {
    list: () => listSections(doc),
    current: (index) => sections(doc)[index]?.info,
    set: (index, resolved) => {
      const list = sections(doc)
      const section = list[index]
      if (!section) return `section ${index} does not exist`
      store(doc, section, pageSetup.applyResolvedPageSetup(section.info.sectPrXml, resolved))
      // the header/footer tool reads and may re-write the flag; keep both stores agreeing
      if (index === list.length - 1 && resolved.titlePg !== undefined) {
        doc.side.titlePg = resolved.titlePg
        doc.side.titlePgDirty = true
      }
      return null
    },
    insertBreak: (type, afterBlockIndex) => {
      const all = sections(doc)
      const index = sectionAt(all, Math.max(afterBlockIndex, 0))
      const { sectPrXml } = all[index]!.info
      const pm = doc.editor.state.doc
      let pos = 0
      for (let i = 0; i <= afterBlockIndex && i < pm.childCount; i++) pos += pm.child(i).nodeSize
      doc.editor
        .chain()
        .insertContentAt(pos, {
          type: 'docProtected',
          attrs: {
            docxIndex: null,
            blockType: 'passthrough',
            label: 'Section break paragraph',
            previewText: '',
            genXml: breakXml(sectPrXml),
          },
        })
        .run()
      store(doc, sections(doc)[index + 1]!, applySectionStartType(sectPrXml, type))
      return null
    },
  }
}

/**
 * Fold pending sectPr edits into the save: the trailing one travels verbatim as
 * SaveOptions.trailingSectPr (the engine owns the hidden block), the others
 * replace the sectPr inside their section-break paragraph wherever the plan
 * put it: untouched (original bytes), regenerated after a body edit (the
 * paragraph's pPr passthrough) or rewritten as an XML fragment.
 */
export function applySectionEdits(
  doc: OpenDocument,
  plan: Pick<SavePlan, 'saveBlocks' | 'saveBlockIndexByDocx'>,
): { saveBlocks: SaveBlock[]; options: Partial<SaveOptions> } {
  const { parsed, side } = doc
  if (side.sectPr.size === 0) return { saveBlocks: plan.saveBlocks, options: {} }
  const options: Partial<SaveOptions> = {}
  const out = [...plan.saveBlocks]
  for (const [docxIndex, xml] of side.sectPr) {
    const block = parsed.blocks.find((b) => b.docxIndex === docxIndex)
    // the last section ends in no paragraph
    if (block?.hidden || !block?.originalXml?.includes('<w:sectPr')) {
      options.trailingSectPr = xml
      continue
    }
    const at = plan.saveBlockIndexByDocx.get(docxIndex)
    const fb = at === undefined ? undefined : out[at]
    if (!fb) continue
    if (fb.kind === 'original') {
      out[at!] = { ...fb, kind: 'xml', xml: withSectPr(block.originalXml, xml), docxIndex }
    } else if (fb.kind === 'generated' && fb.block.rawPPr && sectPrOf(fb.block.rawPPr)) {
      out[at!] = { ...fb, block: { ...fb.block, rawPPr: withSectPr(fb.block.rawPPr, xml) } }
    } else if (fb.kind === 'generated' && fb.block.sectPr) {
      out[at!] = { ...fb, block: { ...fb.block, sectPr: xml } }
    } else if (fb.kind === 'xml' && sectPrOf(fb.xml)) {
      out[at!] = { ...fb, xml: withSectPr(fb.xml, xml) }
    }
  }
  return { saveBlocks: out, options }
}
