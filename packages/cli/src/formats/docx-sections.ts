// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { defaultSectPrXml, readSections, sectionFromSectPr } from '@gladoffice/docx-engine'
import { saveSections } from '@gladoffice/docs-core/editor/section-save'
import {
  insertNewBreak,
  sectionsInText,
  setNewBreak,
  storeStrips,
  type SectionInText,
} from '@gladoffice/docs-core/editor/sections-in-text'
import type { OpenDocument } from './docx'

import type { AiPageSetupAccess, AiSectionState } from '@gladoffice/docs-core/ai/page-setup'
import type { SavePlan } from '@gladoffice/docs-core/editor/convert'
import {
  withStrips,
  type HfSectionState,
  type HfStrips,
} from '@gladoffice/docs-core/editor/hf-sections'

/** The sections of the text; edits to the opened file's wait in `side.sectPr` until the save. */
export function sections(doc: OpenDocument): SectionInText[] {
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
  return withStrips({
    sections: sections(doc).map(({ info }) => info),
    edits: side.hfEdits,
    links: side.hfLinks,
    docStrips: side.hfDoc,
    parsed: doc.parsed,
  })
}

export function setStrips(doc: OpenDocument, next: HfStrips): void {
  const { edits, links } = storeStrips(doc.editor, sections(doc), next)
  Object.assign(doc.side, { hfEdits: edits, hfLinks: links })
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
    insertBreak: (type, after) =>
      insertNewBreak(doc.editor, sections(doc), ({ info }) => info.sectPrXml, type, after)
        ? null
        : 'the break could not be inserted there',
  }
}

/** The save's blocks and options for the sections, their headers and their footers. */
export function sectionSave(doc: OpenDocument, plan: SavePlan) {
  const { parsed, side } = doc
  const list = sections(doc)
  const { saveBlocks, options } = saveSections(
    list,
    hfState(doc),
    plan,
    parsed.blocks,
    ({ info }) => info.sectPrXml,
  )
  const trailingSectPr = side.sectPr.get(list.at(-1)!.info.lastBlockIndex)
  return { saveBlocks, options: { trailingSectPr, ...options } }
}
