// SPDX-License-Identifier: Apache-2.0
import { dateLang } from '@gladoffice/docs-core/editor/hf-text'
import type { HfStore } from '@gladoffice/docs-core/ai/hf-access'
import { withStrips } from '@gladoffice/docs-core/editor/hf-sections'
import { effectiveSectPr } from '../effective-sect-pr'
import type { AiPageSetupAccess } from '@gladoffice/docs-core/ai/page-setup'
import { applyResolvedPageSetup } from '@gladoffice/docs-core/editor/apply-page-setup'
import { hfTexts, textOutsideBody } from '@gladoffice/docs-core/ai/find-places'
import {
  insertNewBreak,
  sectionsInText,
  setNewBreak,
  storeStrips,
} from '@gladoffice/docs-core/editor/sections-in-text'
import type { ReviewContext } from '../review-actions'
import type { FileActionContext } from '../file-actions'
import type { FindPanelProps } from '../find-panel-actions'
import { sourceOf } from '../settle-elsewhere'
import { captureDocsStores, installDocsStores, type DocsStoreSnapshot } from './document-stores'

export function createDocumentStores(
  getFile: () => FileActionContext,
  getReview: () => ReviewContext,
  getDeletedBreaks: () => ReadonlySet<number> | undefined,
  getTrackMode: () => { on: boolean; forced: boolean },
) {
  const replaceElsewhere: NonNullable<FindPanelProps['replaceElsewhere']> = async (...asked) => {
    const { replaceAllElsewhere } = await import('../replace-elsewhere')
    return replaceAllElsewhere(getFile, ...asked)
  }
  function read(file = getFile()) {
    const editor = file.editor!
    const sections = () =>
      sectionsInText(editor.state.doc, file.sections, file.doc?.parsed, getDeletedBreaks())
    const lang = () => dateLang(file.doc?.parsed.docDefaults, editor.state.doc)
    const hfStore: HfStore = {
      lang,
      state: () =>
        withStrips({
          sections: sections().map(({ info }) => info),
          edits: file.sectionHfEdits,
          links: file.hfLinks,
          docStrips: { header: file.header, footer: file.footer, variants: file.hfVariants },
          parsed: sourceOf(file),
        }),
      setStrips(next) {
        const { edits, links } = storeStrips(editor, sections(), next)
        file.setSectionHfEdits(edits)
        file.setHfLinks(links)
      },
      variantOn: (view) => (view === 'first' ? file.titlePg : file.evenOddHf),
      setVariant(view, on) {
        if (view === 'first') {
          file.setTitlePg(on)
          file.setTitlePgDirty(true)
        } else {
          file.setEvenOddHf(on)
          file.setEvenOddHfDirty(true)
        }
      },
    }
    const pageSetup = {
      current: (index) => sections()[index]?.info,
      set(index, resolved) {
        const section = sections()[index]
        if (!section) return `Section ${index} no longer exists.`
        const { info } = section
        const { settings, titlePg, pgNum } = resolved
        if (info.pendingBreak) {
          setNewBreak(editor, section, applyResolvedPageSetup(info.sectPrXml, resolved))
          return null
        }
        const at = file.sections.findIndex((s) => s.lastBlockIndex === info.lastBlockIndex)
        const next = {
          ...file.sections[at]!,
          settings,
          titlePg: titlePg ?? info.titlePg,
          ...(pgNum ? { pageNumberStart: pgNum.start, pageNumberFmt: pgNum.fmt } : {}),
        }
        file.setSections(file.sections.map((entry, i) => (i === at ? next : entry)))
        const resized = settings !== info.settings
        if (at === file.sections.length - 1) {
          if (resized) {
            file.setSection(settings)
            file.setSectionDirty(true)
          }
          if (titlePg !== undefined) {
            file.setTitlePg(titlePg)
            file.setTitlePgDirty(true)
          }
          if (pgNum) file.setPgNumEdit(pgNum)
        } else {
          if (resized || titlePg !== undefined)
            file.setSectionsDirty([...new Set([...file.sectionsDirty, at])])
          if (pgNum) file.setPgNumDirtySections([...new Set([...file.pgNumDirtySections, at])])
        }
        return null
      },
      insertBreak: (type, after) =>
        insertNewBreak(editor, sections(), (s) => effectiveSectPr(file, s), type, after)
          ? null
          : 'The section break could not be inserted here.',
    } satisfies Omit<AiPageSetupAccess, 'list'>
    return {
      sections,
      pageSetup,
      hfStore,
      lang,
      texts: (numbers?: readonly number[]) => hfTexts(hfStore, numbers),
      notes: (kind: 'footnote' | 'endnote') =>
        kind === 'footnote' ? file.footnotes : file.endnotes,
      comments: () => file.comments,
    }
  }
  return {
    capture: () => captureDocsStores(getFile()),
    install: (next: DocsStoreSnapshot) => installDocsStores(getFile(), next),
    getFile,
    getReview,
    getTrackMode,
    read,
    replaceElsewhere,
    outsideBody() {
      const { texts, notes, comments } = read()
      return textOutsideBody({ texts }, { list: notes }, { list: comments })
    },
  }
}

export type DocumentStores = ReturnType<typeof createDocumentStores>
