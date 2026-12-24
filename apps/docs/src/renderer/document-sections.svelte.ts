// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  applySectionSettings,
  applyTitlePg,
  applyPageNumType,
  type SectionInfo,
  DEFAULT_SECTION,
  applySectionStartType,
  type CustomNumberingLevel,
  type NumberingDef,
} from '@gladoffice/docx-engine'
import { sectionIndexAtBlock, patchPendingSectPr } from '@gladoffice/docs-core/ai/pending-sections'
import {
  type NumberingContext,
  createCustomListDef as createCustomListDefImpl,
  allocateListNumId as allocateListNumIdImpl,
  restartNumbering as restartNumberingImpl,
  continueNumbering as continueNumberingImpl,
  changeListLevel as changeListLevelImpl,
  currentListTarget as currentListTargetImpl,
  installListNumIdFill,
} from './numbering-actions'
import { pendingNumberingDirty } from './doc-state'
import type { ListDialogKind } from './list-dialog-model'
import {
  recentListPresets,
  documentListPresets,
  rememberListPreset,
  numberPresetLevels,
} from './list-presets'
import { untrack } from 'svelte'
import { dateLang } from '@gladoffice/docs-core/editor/hf-text'
import { dateResult } from '@gladoffice/docs-core/editor/date-field'
import { insertInlineField } from './inline-field-actions'
import type { Mark as PmMark } from '@tiptap/pm/model'
import { getActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import type { DocumentState } from './document-state.svelte'
import { fieldMarks } from '@gladoffice/docs-core/editor/field-codes'
import type { DocumentEditor } from './document-editor.svelte'
import type { DocumentPanels } from './document-panels.svelte'
import type { DocumentFile } from './document-file.svelte'
import type { StoreUndo } from './document-controller.svelte'

/**
 * Sections and section breaks, fields, list numbering and list dialogs, page-number formats
 * (document-controller.svelte.ts).
 */
export function createDocumentSections(
  st: DocumentState,
  ed: DocumentEditor,
  panels: DocumentPanels,
  file: DocumentFile,
  late: StoreUndo,
) {
  const {
    setSections,
    setTrailingStartType,
    setSectionsDirty,
    t,
    setStatus,
    setPendingNumbering,
    hfEditorRef,
    setPgNumModal,
    setPgNumEdit,
    setPgNumDirtySections,
  } = st
  const { editor } = ed
  const { setStyleUpserts, editorRef } = panels
  const effectiveSectPrXml = (idx: number): string | null => {
    const sec = st.sections[idx]
    if (!sec) return null
    if (sec.pendingBreak) return sec.sectPrXml
    const isLast = idx === st.sections.length - 1
    let xml = sec.sectPrXml
    if (isLast ? st.sectionDirty : st.sectionsDirty.includes(idx)) {
      xml = applySectionSettings(xml, (isLast && st.section) || sec.settings)
      xml = applyTitlePg(xml, isLast ? st.titlePg : sec.titlePg)
    } else if (isLast && st.titlePgDirty) {
      xml = applyTitlePg(xml, st.titlePg)
    }
    if (isLast ? st.pgNumEdit !== null : st.pgNumDirtySections.includes(idx)) {
      const pg = isLast ? st.pgNumEdit : { fmt: sec.pageNumberFmt, start: sec.pageNumberStart }
      xml = applyPageNumType(xml, pg?.fmt, pg?.start)
    }
    return xml
  }

  const insertSectionBreak = $derived.by(() => {
    void [
      editor,
      st.doc,
      st.sections,
      st.activeSection,
      st.section,
      st.sectionDirty,
      st.sectionsDirty,
      st.titlePg,
      st.titlePgDirty,
      st.pgNumEdit,
      st.pgNumDirtySections,
    ]
    return (
      type: SectionInfo['startType'],
      afterBlockIndex?: number,
      // the AI tool's own section mirror (fresh between renders) and the sectPr copy it chose
      ai?: { sectPr: string; sections: SectionInfo[] },
    ) => {
      if (!editor || !st.doc) return
      const pmDoc = editor.state.doc
      const live = ai?.sections ?? st.sections
      // an explicit block (AI tool) targets that block's section instead of the cursor's
      const targetSection =
        afterBlockIndex === undefined
          ? st.activeSection
          : sectionIndexAtBlock(pmDoc, live, Math.max(afterBlockIndex, 0))
      const target = live[targetSection]
      const sectPrCopy =
        ai?.sectPr ||
        effectiveSectPrXml(targetSection) ||
        applySectionSettings(
          '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>',
          st.section ?? st.sections[0]?.settings ?? DEFAULT_SECTION,
        )
      const genXml = `<w:p><w:pPr>${sectPrCopy}</w:pPr></w:p>`
      // an unsaved section's sectPr lives in its own break paragraph: write the
      // type there before the copy goes in (the copy carries the same XML)
      const pendingXml = target?.pendingBreak ? applySectionStartType(target.sectPrXml, type) : null
      if (pendingXml) patchPendingSectPr(editor, live, targetSection, pendingXml)
      const { $head: headPosition } = editor.state.selection
      let pos = headPosition.depth > 0 ? headPosition.after(1) : headPosition.pos
      if (afterBlockIndex !== undefined) {
        pos = 0
        for (let i = 0; i <= afterBlockIndex && i < pmDoc.childCount; i++)
          pos += pmDoc.child(i).nodeSize
      }
      const chain = editor.chain().focus()
      // the paragraph and the type written above are one undo step
      if (pendingXml) chain.setMeta('appendedTransaction', editor.state.tr)
      chain
        .insertContentAt(pos, {
          type: 'docProtected',
          attrs: {
            blockType: 'passthrough',
            label: 'Section break paragraph',
            previewText: '',
            genXml,
          },
        })
        .run()
      // the section after the break is terminated by the "original current section sectPr",
      // whose w:type decides how the new section starts: always write the chosen type back
      // (including a nextPage reset, so a leftover continuous from the original section doesn't linger)
      if (pendingXml) {
        setSections((prev) =>
          prev.map((s, i) =>
            i === targetSection ? { ...s, startType: type, sectPrXml: pendingXml } : s,
          ),
        )
      } else if (live.length === 0 || targetSection === live.length - 1) {
        setTrailingStartType(type)
      } else {
        setSections((prev) =>
          prev.map((s, i) => (i === targetSection ? { ...s, startType: type } : s)),
        )
        setSectionsDirty((d) => (d.includes(targetSection) ? d : [...d, targetSection]))
      }
      const labels: Record<SectionInfo['startType'], string> = {
        nextPage: t('appBreakNextPage'),
        continuous: t('appBreakContinuous'),
        evenPage: t('appBreakEvenPage'),
        oddPage: t('appBreakOddPage'),
        // parse-only start type (single-column: acts like next page); the UI never inserts it
        nextColumn: t('appBreakNextPage'),
      }
      if (st.doc.filePath) {
        setStatus(t('appSectionBreakInserted', { type: labels[type] }))
      } else {
        setStatus(t('appSectionBreakPending'))
      }
    }
  })

  const numIdFloorRef = { current: 0 }

  const numberingCtxRef = {
    get current(): NumberingContext {
      return {
        editor,
        doc: st.doc,
        pendingNumbering: st.pendingNumbering,
        setPendingNumbering,
        numIdFloorRef,
        setStatus,
        withStoreUndo: late.withStoreUndo,
        linkStyle: (styleId, numId, ilvl) =>
          setStyleUpserts((prev) => ({
            ...prev,
            [styleId]: {
              ...(prev[styleId] ?? { styleId }),
              styleId,
              pPr: { ...(prev[styleId]?.pPr ?? {}), numPr: { numId, ilvl } },
            },
          })),
      }
    },
  }

  const createCustomListDef = $derived.by(() => {
    void []
    return (levels: CustomNumberingLevel[]) =>
      late.withNextEdit(() => createCustomListDefImpl(numberingCtxRef.current, levels))
  })

  const allocateListNumId = $derived.by(() => {
    void []
    return (kind: 'bullet' | 'ordered') =>
      late.withNextEdit(() => allocateListNumIdImpl(numberingCtxRef.current, kind))
  })

  const restartNumbering = $derived.by(() => {
    void []
    return () => restartNumberingImpl(numberingCtxRef.current)
  })

  const continueNumbering = $derived.by(() => {
    void []
    return () => continueNumberingImpl(numberingCtxRef.current)
  })

  let listDialog = $state.raw<ListDialogKind | null>(null)
  const setListDialog = (
    value: ListDialogKind | null | ((previous: ListDialogKind | null) => ListDialogKind | null),
  ): void => {
    listDialog =
      typeof value === 'function'
        ? (value as (previous: ListDialogKind | null) => ListDialogKind | null)(listDialog)
        : value
  }

  let listRecentsEpoch = $state.raw(0)
  const setListRecentsEpoch = (
    value:
      typeof listRecentsEpoch | ((previous: typeof listRecentsEpoch) => typeof listRecentsEpoch),
  ): void => {
    listRecentsEpoch =
      typeof value === 'function'
        ? (value as (previous: typeof listRecentsEpoch) => typeof listRecentsEpoch)(
            listRecentsEpoch,
          )
        : value
  }

  const recentLists = $derived.by(() => {
    void [listRecentsEpoch]
    return (() => ({
      bullets: recentListPresets('bullets'),
      numbers: recentListPresets('numbers'),
      multi: recentListPresets('multi'),
    }))()
  })

  // the markers follow the pending numbering however it changed: an AI edit's store step,
  // Undo, Redo or a dialog (docs/spec/docs-shared-agent.md, List numbering). A document that
  // shows its own definitions with nothing pending needs nothing: the overlay loads on use.
  $effect(() => {
    void [st.doc, st.pendingNumbering, editor]
    untrack(() => {
      const parsed = st.doc?.parsed.numbering
      const shown = (editor.storage.listNumbering as { defs?: unknown } | undefined)?.defs
      if (!parsed || (!pendingNumberingDirty(st.pendingNumbering) && shown === parsed)) return
      void import('@gladoffice/docs-core/editor/numbering-overlay').then(
        ({ refreshNumberingOverlay }) =>
          refreshNumberingOverlay(editor, st.doc?.parsed.numbering, st.pendingNumbering),
      )
    })
  })

  const documentLists = $derived.by(() => {
    void [st.doc, st.pendingNumbering.newDefs, editor]
    return (() => {
      if (!st.doc) return undefined
      const defs = new Map(st.doc.parsed.numbering)
      for (const d of st.pendingNumbering.newDefs) {
        const overlay = (
          editor?.storage.listNumbering as { defs?: Map<string, NumberingDef> } | undefined
        )?.defs?.get(d.numId)
        if (overlay) defs.set(d.numId, overlay)
      }
      return documentListPresets(defs.values())
    })()
  })

  const applyDefinedList = $derived.by(() => {
    void [editor]
    const apply = (levels: CustomNumberingLevel[], kind: 'bullets' | 'numbers' | 'multi') => {
      if (!editor) return
      const numId = createCustomListDefImpl(numberingCtxRef.current, levels)
      if (!numId) return
      rememberListPreset(kind, levels)
      setListRecentsEpoch((n) => n + 1)
      const ilvl = editor.isActive('docListItem')
        ? Number(editor.getAttributes('docListItem').ilvl) || 0
        : 0
      editor
        .chain()
        .focus()
        .setNode('docListItem', {
          kind: levels[0]?.numFmt === 'bullet' ? 'bullet' : 'ordered',
          numId,
          ilvl,
        })
        .run()
      setListDialog(null)
    }
    return (...defined: Parameters<typeof apply>) => late.withStoreUndo(() => apply(...defined))
  })

  const changeListLevel = $derived.by(() => {
    void [editor]
    return (ilvl: number) => {
      if (editor) changeListLevelImpl(editor, ilvl)
    }
  })

  const listTarget = $derived(listDialog ? currentListTargetImpl(numberingCtxRef.current) : null)

  $effect(() => {
    void [editor, allocateListNumId, createCustomListDef]
    return untrack(() => {
      if (!editor) return
      const storage = editor.storage.autocorrect
      storage.hooks = {
        bulletNumId: () => allocateListNumId('bullet'),
        numberedNumId: (numFmt, pattern, start) => {
          const levels = numberPresetLevels(numFmt, pattern)
          if (start > 1) levels[0] = { ...levels[0], start }
          return createCustomListDef(levels)
        },
      }
      return () => {
        storage.hooks = null
      }
    })
  })

  const fieldValue = $derived.by(() => {
    void [st.pageInfo, st.doc]
    return (instr: string): string => {
      const kw = instr.trim().split(/\s+/)[0]?.toUpperCase()
      switch (kw) {
        case 'DATE':
        case 'TIME':
          if (!editor) return ''
          return dateResult(
            kw,
            instr,
            new Date(),
            dateLang(st.doc?.parsed.docDefaults, editor.state.doc),
          )
        case 'NUMPAGES':
          return String(st.pageInfo.total)
        case 'PAGE':
          return String(st.pageInfo.current)
        case 'FILENAME':
          return st.doc?.fileName ?? ''
        default:
          return ''
      }
    }
  })

  const insertField = $derived.by(() => {
    void [editor, fieldValue, st.doc, st.readMode, file.isProtected]
    return (instr: string) => {
      if (
        insertInlineField(
          editor,
          instr,
          fieldValue(instr),
          () => !!st.doc && !st.readMode && !file.isProtected,
        )
      ) {
        setStatus(t('appFieldInserted', { instr }))
      }
    }
  })

  const updateFields = $derived.by(() => {
    void [editor, fieldValue]
    return () => {
      if (!editor) return
      const { state, view } = editor
      const jobs: Array<{ from: number; to: number; text: string; marks: readonly PmMark[] }> = []
      state.doc.descendants((node, pos) => {
        const marks = fieldMarks(node)
        const mark = marks.find((m) => m.type.name === 'instrField')
        if (!mark) return
        const next = fieldValue(String(mark.attrs.instr))
        if (next && next !== node.text) {
          jobs.push({ from: pos, to: pos + node.nodeSize, text: next, marks })
        }
      })
      if (jobs.length === 0) {
        setStatus(t('appNoFieldsToUpdate'))
        return
      }
      let tr = state.tr
      for (const j of jobs.sort((a, b) => b.from - a.from)) {
        tr = tr.replaceWith(j.from, j.to, state.schema.text(j.text, [...j.marks]))
      }
      view.dispatch(tr)
      setStatus(t('appFieldsUpdated', { n: jobs.length }))
    }
  })

  $effect(() => {
    void [editor]
    return untrack(() => {
      editorRef.current = editor
    })
  })

  $effect(() => {
    void [editor, allocateListNumId]
    return untrack(() => (editor ? installListNumIdFill(editor, allocateListNumId) : undefined))
  })

  function pgNumTargetIsCurrent(): boolean {
    const sub = getActiveSubEditor()
    return (
      !!st.pgNumTarget &&
      !st.disposed &&
      st.doc?.parsed === st.pgNumTarget.owner &&
      st.sections[st.pgNumTarget.index] === st.pgNumTarget.section &&
      !st.readMode &&
      !file.isProtected &&
      !editor.isDestroyed &&
      editor.isEditable &&
      (!sub || (!!st.hfEditing && sub === hfEditorRef.current?.editor && sub.isEditable))
    )
  }
  const openPgNumModal = $derived.by(() => {
    void [st.sections, st.activeSection, st.hfEditing]
    return () => {
      const sub = getActiveSubEditor()
      const index = Math.min(
        st.hfEditing && sub === hfEditorRef.current?.editor
          ? st.hfEditing.section
          : st.activeSection,
        st.sections.length - 1,
      )
      const sec = st.sections[index]
      if (!st.doc || !sec) return
      st.pgNumTarget = { owner: st.doc.parsed, section: sec, index }
      if (!pgNumTargetIsCurrent()) {
        st.pgNumTarget = null
        return
      }
      setPgNumModal({
        fmt: sec?.pageNumberFmt ?? 'decimal',
        start: sec?.pageNumberStart !== undefined ? String(sec.pageNumberStart) : '',
      })
    }
  })

  const applyPgNumFormat = $derived.by(() => {
    void [st.pgNumModal, st.sections, st.pgNumTarget]
    return () => {
      if (!st.pgNumModal || !st.pgNumTarget || !pgNumTargetIsCurrent()) return
      const fmt = st.pgNumModal.fmt === 'decimal' ? undefined : st.pgNumModal.fmt
      const start =
        st.pgNumModal.start.trim() === ''
          ? undefined
          : Math.max(0, parseInt(st.pgNumModal.start, 10) || 0)
      const idx = st.pgNumTarget.index
      late.withStoreUndo(() => {
        if (idx >= 0) {
          setSections((prev) =>
            prev.map((s, i) =>
              i === idx ? { ...s, pageNumberFmt: fmt, pageNumberStart: start } : s,
            ),
          )
        }
        if (idx < 0 || idx === st.sections.length - 1) {
          setPgNumEdit({
            ...(fmt !== undefined ? { fmt } : {}),
            ...(start !== undefined ? { start } : {}),
          })
        } else {
          setPgNumDirtySections((d) => (d.includes(idx) ? d : [...d, idx]))
        }
      })
      setPgNumModal(null)
      setStatus(t('appPgNumFormatSet'))
    }
  })

  return {
    get insertSectionBreak() {
      return insertSectionBreak
    },
    numberingCtxRef,
    get createCustomListDef() {
      return createCustomListDef
    },
    get allocateListNumId() {
      return allocateListNumId
    },
    get restartNumbering() {
      return restartNumbering
    },
    get continueNumbering() {
      return continueNumbering
    },
    get listDialog() {
      return listDialog
    },
    setListDialog,
    setListRecentsEpoch,
    get recentLists() {
      return recentLists
    },
    get documentLists() {
      return documentLists
    },
    get applyDefinedList() {
      return applyDefinedList
    },
    get changeListLevel() {
      return changeListLevel
    },
    get listTarget() {
      return listTarget
    },
    get fieldValue() {
      return fieldValue
    },
    get insertField() {
      return insertField
    },
    get updateFields() {
      return updateFields
    },
    pgNumTargetIsCurrent,
    get openPgNumModal() {
      return openPgNumModal
    },
    get applyPgNumFormat() {
      return applyPgNumFormat
    },
  }
}

export type DocumentSections = ReturnType<typeof createDocumentSections>
