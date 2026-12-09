// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import {
  type StyleUpsert,
  applyPageNumType,
  applySectionSettings,
  applySectionStartType,
  applyTitlePg,
  nextNoteId,
  pendingHeadingLevel,
  type SectionInfo,
} from '@gladoffice/docx-engine'
import { applyHfText, hfEditText } from '@gladoffice/docs-core/editor/hf-text'
import { applyResolvedPageSetup, describeSection } from '@gladoffice/docs-core/ai/page-setup'
import { patchPendingSectPr, sectionIndexAtBlock } from '@gladoffice/docs-core/ai/pending-sections'
import { protectedNoteMarkBlock } from '@gladoffice/docs-core/ai/note-ops'
import { type AiStyleInfo } from '@gladoffice/docs-core/ai/style-ops'
import { paraIdLookup, type ParaIdLookup } from '@gladoffice/docs-core/ai/block-ids'
import type { englishDesignPresets } from '@gladoffice/docs-core/editor/theme-presets'
import type { AiInfoAccess } from '@gladoffice/docs-core/ai/info-tool'
import type { DocInfo } from '@gladoffice/ooxml-repair/doc-info-fields'
import { openedGitFileInfo } from '../../web/git-file-info'
import {
  addCommentAt,
  replyToComment,
  resolveComment,
  editComment,
  deleteComment,
  type ReviewContext,
} from '../review-actions'
import { hfCommitTarget, resolveHf, type HfSectionState } from '../hf-sections'
import type { HfView } from '../doc-state'
import type { FileActionContext } from '../file-actions'
import type { DocsAgentReads } from './agent-surface'
import {
  captureDocsStores,
  draftDocsContext,
  installDocsStores,
  type DocsStoreAuthority,
  type DocsStoreSnapshot,
} from './document-stores'

/** one id lookup per parsed file: a save or reload parses again and gets its own */
const paraIdLookups = new WeakMap<object, ParaIdLookup>()
const noIds: ParaIdLookup = () => undefined
// the Design tab's presets stay out of Docs' first open; set_design waits for them
let presets: ReturnType<typeof englishDesignPresets> | null = null
function paraIdsOf(blocks: Parameters<typeof paraIdLookup>[0] | undefined): ParaIdLookup {
  if (!blocks) return noIds
  let lookup = paraIdLookups.get(blocks)
  if (!lookup) paraIdLookups.set(blocks, (lookup = paraIdLookup(blocks)))
  return lookup
}

export interface DocsAgentStorePort extends DocsStoreAuthority {
  read(): DocsAgentReads
  prepare(editor: Editor): {
    accesses: DocsAgentReads
    before: DocsStoreSnapshot
    after(): DocsStoreSnapshot
  }
}

/** Shared controller setters and core tools, without UI focus/save side effects. */
export function createDocsAgentStores(
  getFile: () => FileActionContext,
  getReview: () => ReviewContext,
  getHeaderSections?: () => SectionInfo[],
  getTrackMode?: () => { on: boolean; forced: boolean },
): DocsAgentStorePort {
  return {
    capture: () => captureDocsStores(getFile()),
    install: (next) => installDocsStores(getFile(), next),
    read: () => accesses(getFile(), getReview(), false, getHeaderSections?.(), getTrackMode),
    prepare(editor) {
      const before = captureDocsStores(getFile())
      const draft = draftDocsContext(getFile(), editor)
      return {
        accesses: accesses(
          draft.context,
          getReview(),
          true,
          getHeaderSections ? structuredClone(getHeaderSections()) : undefined,
          getTrackMode,
        ),
        before,
        after: draft.snapshot,
      }
    },
  }
}

/**
 * The Info as the Document properties dialog shows it (the session's choice, else a
 * `.gladdoc`'s own, else the Word package's) and stored as its OK stores it: the session's
 * choice, so the document is unsaved and no undo step is made. The choice is kept here too,
 * since a run's draft context holds the value it started with.
 */
function infoAccess(file: FileActionContext): AiInfoAccess {
  let chosen: DocInfo | undefined
  return {
    async read() {
      const known = chosen ?? file.docInfo ?? openedGitFileInfo()
      if (known) return known
      const { readDocInfo } = await import('@gladoffice/ooxml-repair/doc-info')
      return readDocInfo(file.doc?.parsed.internal.originalBytes ?? new Uint8Array())
    },
    choose(info) {
      chosen = info
      file.setDocInfo?.(info)
    },
  }
}

function accesses(
  file: FileActionContext,
  review: ReviewContext,
  isolated = false,
  headerSections?: SectionInfo[],
  getTrackMode?: () => { on: boolean; forced: boolean },
): DocsAgentReads {
  const editor = file.editor!
  const quiet = () => {}
  const reviewContext: ReviewContext = {
    ...review,
    editor,
    doc: file.doc,
    dirtyRef: file.dirtyRef,
    get comments() {
      return file.comments
    },
    get footnotes() {
      return file.footnotes
    },
    get endnotes() {
      return file.endnotes
    },
    setComments: (next) =>
      file.setComments(typeof next === 'function' ? next(file.comments) : next),
    setCommentsDirty: file.setCommentsDirty,
    setFootnotes: (next) =>
      file.setFootnotes(typeof next === 'function' ? next(file.footnotes) : next),
    setEndnotes: (next) =>
      file.setEndnotes(typeof next === 'function' ? next(file.endnotes) : next),
    setNotesDirty: file.setNotesDirty,
    ...(isolated
      ? {
          setStatus: quiet,
          setShowComments: quiet,
          setCommentComposing: quiet,
          setCommentFocus: quiet,
        }
      : {}),
  }
  const hfState = (): HfSectionState => ({
    sections: headerSections ?? file.sections,
    edits: file.sectionHfEdits,
    links: file.hfLinks,
    docStrips: { header: file.header, footer: file.footer, variants: file.hfVariants },
    parsed: file.doc?.parsed,
  })
  const hfIndex = (kind: 'header' | 'footer') =>
    kind === 'header' ? 0 : Math.max(0, (headerSections ?? file.sections).length - 1)
  /** a style definition over the pending one, as define_style and the Styles pane write it */
  const upsertStyle = (up: StyleUpsert) => {
    const previous = file.styleUpserts[up.styleId]
    file.setStyleUpserts({
      ...file.styleUpserts,
      [up.styleId]: previous
        ? {
            ...previous,
            ...up,
            pPr: up.pPr || previous.pPr ? { ...previous.pPr, ...up.pPr } : undefined,
            rPr: up.rPr || previous.rPr ? { ...previous.rPr, ...up.rPr } : undefined,
          }
        : up,
    })
  }
  const hfValue = (kind: 'header' | 'footer', view: HfView) =>
    resolveHf(hfState(), hfIndex(kind), kind, view).value
  const effective = (index: number): string => {
    const sec = file.sections[index]
    if (sec.pendingBreak) return sec.sectPrXml
    const last = index === file.sections.length - 1
    let xml = sec.sectPrXml
    if (last ? file.sectionDirty : file.sectionsDirty.includes(index)) {
      xml = applySectionSettings(xml, (last && file.section) || sec.settings)
      xml = applyTitlePg(xml, last ? file.titlePg : sec.titlePg)
    } else if (last && file.titlePgDirty) xml = applyTitlePg(xml, file.titlePg)
    if (last ? file.pgNumEdit !== null : file.pgNumDirtySections.includes(index)) {
      const pg = last ? file.pgNumEdit : { fmt: sec.pageNumberFmt, start: sec.pageNumberStart }
      xml = applyPageNumType(xml, pg?.fmt, pg?.start)
    }
    return xml
  }
  return {
    references: file,
    comments: {
      list: () => file.comments,
      add: (range, text, meta) =>
        addCommentAt(reviewContext, range, text, meta.author ?? 'AI Assistant', meta.initials),
      reply: (parent, text) => replyToComment(reviewContext, parent, text, 'AI Assistant'),
      resolve(id, done = true) {
        if (!file.comments.some((entry) => entry.id === id)) return false
        resolveComment(reviewContext, id, done)
        return true
      },
      edit(id, text) {
        if (!file.comments.some((entry) => entry.id === id)) return false
        editComment(reviewContext, id, text)
        return true
      },
      remove(id) {
        if (!file.comments.some((entry) => entry.id === id)) return false
        deleteComment(reviewContext, id)
        return true
      },
    },
    notes: {
      list: (kind) => (kind === 'footnote' ? file.footnotes : file.endnotes),
      add(kind, text) {
        const list = kind === 'footnote' ? file.footnotes : file.endnotes
        const id = nextNoteId(list)
        ;(kind === 'footnote' ? file.setFootnotes : file.setEndnotes)([...list, { id, text }])
        file.setNotesDirty(true)
        return id
      },
      remove(kind, id) {
        const list = kind === 'footnote' ? file.footnotes : file.endnotes
        if (!list.some((entry) => entry.id === id)) return false
        ;(kind === 'footnote' ? file.setFootnotes : file.setEndnotes)(
          list.filter((entry) => entry.id !== id),
        )
        file.setNotesDirty(true)
        return true
      },
      replace(kind, id, next) {
        const list = kind === 'footnote' ? file.footnotes : file.endnotes
        if (!list.some((entry) => entry.id === id)) return false
        ;(kind === 'footnote' ? file.setFootnotes : file.setEndnotes)(
          list.map((entry) => (entry.id === id ? next : entry)),
        )
        file.setNotesDirty(true)
        return true
      },
      protectedMarkBlock: (kind, id) =>
        protectedNoteMarkBlock(
          editor.state.doc,
          (block) =>
            typeof block.attrs.genXml === 'string'
              ? block.attrs.genXml
              : typeof block.attrs.docxIndex === 'number'
                ? (file.doc?.parsed.blocks[block.attrs.docxIndex]?.originalXml ?? '')
                : '',
          kind,
          id,
        ),
    },
    headerFooter: {
      read() {
        const text = (kind: 'header' | 'footer', view: HfView) => {
          const value = hfValue(kind, view)
          return value ? hfEditText(value) : ''
        }
        return {
          header: text('header', 'default'),
          footer: text('footer', 'default'),
          headerFirst: file.titlePg ? text('header', 'first') : null,
          footerFirst: file.titlePg ? text('footer', 'first') : null,
          headerEven: file.evenOddHf ? text('header', 'even') : null,
          footerEven: file.evenOddHf ? text('footer', 'even') : null,
          titlePg: file.titlePg,
          evenOddHf: file.evenOddHf,
          multiSection: file.sections.length > 1,
        }
      },
      set(kind, view, text, format) {
        const target = hfCommitTarget(hfState(), hfIndex(kind), kind, view)
        if (!target) return 'The header/footer section no longer exists.'
        if (view === 'first' && !file.titlePg) {
          file.setTitlePg(true)
          file.setTitlePgDirty(true)
        }
        if (view === 'even' && !file.evenOddHf) {
          file.setEvenOddHf(true)
          file.setEvenOddHfDirty(true)
        }
        file.setSectionHfEdits({
          ...file.sectionHfEdits,
          [target.key]: applyHfText(hfValue(kind, view), text, format),
        })
        return null
      },
    },
    extras: {
      // apply_ops { id } targets: the opened file's paragraph ids (agent-editors.md, Docs block ids)
      paraIdOf: (docxIndex) => paraIdsOf(file.doc?.parsed.blocks)(docxIndex),
      // pending list numbering, carried by the run's store step (docs-shared-agent.md, List numbering)
      lists: {
        parsed: () => file.doc?.parsed.numbering,
        get: () => file.pendingNumbering,
        set: (next) => file.setPendingNumbering(next),
      },
      // A mode of the editor, not a document store: it switches at once, outside the
      // run's undo group, like Review › Track Changes (docs/spec/docs-shared-agent.md).
      ...(getTrackMode
        ? {
            trackChanges: { current: getTrackMode, set: (on: boolean) => file.setTrackChanges(on) },
          }
        : {}),
      // File › Document properties' Info, read and stored as the dialog does
      // (DocumentProperties.svelte; docs/spec/document-info.md, Agents)
      // (live only: a staged draft never stores it; the surface runs the op on the live document)
      ...(isolated ? {} : { info: infoAccess(file) }),
      // the Design tab's Page Color and Themes menus, by their English names
      design: {
        pageColor: () => file.pageColor,
        themes: () => presets?.themes() ?? [],
        fontPresets: () => presets?.fontPresets() ?? [],
        colorPresets: () => presets?.colorPresets() ?? [],
        presetsReady: () =>
          presets
            ? null
            : import('@gladoffice/docs-core/editor/theme-presets').then((m) => {
                presets = m.englishDesignPresets()
              }),
        // Themes › Import DESIGN.md…, as the controller's onImportDesignMd: theme colours and
        // fonts and the heading sizes; the parser loads on use (stylepick.md 8.1)
        async importDesignMd(markdown) {
          const { designMdDocTheme, noTokens } = await import('../designmd-theme')
          let theme: Awaited<ReturnType<typeof designMdDocTheme>>
          try {
            theme = await designMdDocTheme(markdown, file.themeFonts, file.doc?.parsed.styles)
          } catch (error) {
            return {
              error: noTokens(error)
                ? 'This DESIGN.md has no colour tokens; nothing changed.'
                : `The DESIGN.md could not be applied: ${String(error)}`,
            }
          }
          file.setThemeFonts(theme.fonts)
          file.setThemeFontsDirty(true)
          file.setThemeColors(theme.colors)
          file.setThemeColorsDirty(true)
          for (const up of theme.styles) upsertStyle(up)
          const parts = [
            // the file's own words go back to the model only as a short quoted name
            `Applied ${JSON.stringify(theme.name.slice(0, 80))}: theme colors and fonts (headings ${theme.fonts.major}, body ${theme.fonts.minor})`,
            ...(theme.styles.length
              ? [`sizes of ${theme.styles.map((up) => up.styleId).join(', ')}`]
              : []),
            ...theme.missing.map((m) => `${m.family} is not served, kept ${m.kept}`),
          ]
          return { output: `${parts.join('; ')}.` }
        },
        set(patch) {
          if (patch.pageColor !== undefined) {
            file.setPageColor(patch.pageColor)
            file.setPageColorDirty(true)
          }
          if (patch.fonts) {
            file.setThemeFonts(patch.fonts)
            file.setThemeFontsDirty(true)
          }
          if (patch.colors) {
            file.setThemeColors(patch.colors)
            file.setThemeColorsDirty(true)
          }
        },
      },
      styles: {
        list() {
          const styles = new Map<string, AiStyleInfo>()
          for (const style of file.doc?.parsed.styles.values() ?? [])
            if (!style.linkedCharShell)
              styles.set(style.styleId, {
                styleId: style.styleId,
                name: style.name,
                type: style.type,
                ...(style.basedOn ? { basedOn: style.basedOn } : {}),
                ...(style.headingLevel ? { headingLevel: style.headingLevel } : {}),
              })
          for (const up of Object.values(file.styleUpserts)) {
            const previous = styles.get(up.styleId)
            const headingLevel = pendingHeadingLevel(
              up.styleId,
              (id) => file.styleUpserts[id],
              (id) => file.doc?.parsed.styles.get(id),
            )
            styles.set(up.styleId, {
              styleId: up.styleId,
              name: up.name ?? previous?.name ?? up.styleId,
              type: previous?.type ?? up.type ?? 'paragraph',
              ...(up.basedOn === undefined
                ? previous?.basedOn
                  ? { basedOn: previous.basedOn }
                  : {}
                : up.basedOn
                  ? { basedOn: up.basedOn }
                  : {}),
              ...(headingLevel ? { headingLevel } : {}),
              pending: true,
            })
          }
          return [...styles.values()]
        },
        upsert(up) {
          upsertStyle(up)
          return null
        },
      },
      watermark: {
        current: () => file.watermark,
        set(spec) {
          if (spec && 'image' in spec) {
            file.setWatermark(null)
            file.setWatermarkStyle(null)
            file.setWatermarkPicture(spec)
          } else if (spec) {
            const { text, ...style } = spec
            file.setWatermark(text)
            file.setWatermarkStyle(Object.keys(style).length ? style : null)
            file.setWatermarkPicture(null)
          } else {
            file.setWatermark(null)
            file.setWatermarkStyle(null)
            file.setWatermarkPicture(null)
          }
          file.setWatermarkDirty(true)
          return null
        },
      },
    },
    pageSetup: {
      list() {
        const ranges = file.sections.map(() => ({ first: -1, last: -1 }))
        for (let i = 0; i < editor.state.doc.childCount && file.sections.length; i++) {
          const range = ranges[sectionIndexAtBlock(editor.state.doc, file.sections, i)]
          if (range.first < 0) range.first = i
          range.last = i
        }
        return file.sections.map((section, i) =>
          describeSection(section, i, Math.max(ranges[i].first, 0), Math.max(ranges[i].last, 0)),
        )
      },
      current: (index) => file.sections[index],
      set(index, resolved) {
        const sec = file.sections[index]
        if (!sec) return `Section ${index} no longer exists.`
        const nextXml = applyResolvedPageSetup(effective(index), resolved)
        const next: SectionInfo = {
          ...sec,
          settings: resolved.settings,
          titlePg: resolved.titlePg ?? sec.titlePg,
          ...(resolved.pgNum
            ? { pageNumberStart: resolved.pgNum.start, pageNumberFmt: resolved.pgNum.fmt }
            : {}),
        }
        if (sec.pendingBreak) {
          if (!patchPendingSectPr(editor, file.sections, index, nextXml))
            return `Section ${index} no longer exists.`
          next.sectPrXml = nextXml
        }
        file.setSections(file.sections.map((entry, i) => (i === index ? next : entry)))
        if (sec.pendingBreak) return null
        if (file.sections.length <= 1 || index === file.sections.length - 1) {
          file.setSection(resolved.settings)
          file.setSectionDirty(true)
          if (resolved.titlePg !== undefined) {
            file.setTitlePg(resolved.titlePg)
            file.setTitlePgDirty(true)
          }
          if (resolved.pgNum) file.setPgNumEdit(resolved.pgNum)
        } else {
          file.setSectionsDirty([...new Set([...file.sectionsDirty, index])])
          if (resolved.pgNum)
            file.setPgNumDirtySections([...new Set([...file.pgNumDirtySections, index])])
        }
        return null
      },
      insertBreak(type, afterBlockIndex) {
        const doc = editor.state.doc
        const index = sectionIndexAtBlock(doc, file.sections, Math.max(afterBlockIndex, 0))
        const owner = file.sections[index]
        if (!owner) return 'No section is available.'
        const xml = effective(index)
        const remainder = applySectionStartType(xml, type)
        if (owner.pendingBreak && !patchPendingSectPr(editor, file.sections, index, remainder))
          return 'The section break no longer exists.'
        let pos = 0
        for (let i = 0; i <= afterBlockIndex && i < doc.childCount; i++)
          pos += doc.child(i).nodeSize
        editor.commands.insertContentAt(pos, {
          type: 'docProtected',
          attrs: {
            blockType: 'passthrough',
            label: 'Section break paragraph',
            previewText: '',
            genXml: `<w:p><w:pPr>${xml}</w:pPr></w:p>`,
          },
        })
        let last: number | null = null
        for (let i = Math.min(afterBlockIndex, doc.childCount - 1); i >= 0; i--)
          if (typeof doc.child(i).attrs.docxIndex === 'number') {
            last = doc.child(i).attrs.docxIndex
            break
          }
        const created: SectionInfo = {
          ...owner,
          pendingBreak: true,
          sectPrXml: xml,
          lastBlockIndex: last ?? owner.firstBlockIndex - 1,
        }
        const next = [...file.sections]
        next.splice(index, 1, created, {
          ...owner,
          firstBlockIndex: created.lastBlockIndex + 1,
          startType: type,
          ...(owner.pendingBreak ? { sectPrXml: remainder } : {}),
        })
        const shift = (list: number[]) => list.map((i) => (i >= index ? i + 1 : i))
        file.setSections(next)
        file.setSectionsDirty(shift(file.sectionsDirty))
        file.setPgNumDirtySections(shift(file.pgNumDirtySections))
        if (!owner.pendingBreak) {
          if (index === next.length - 2) file.setTrailingStartType(type)
          else file.setSectionsDirty([...new Set([...file.sectionsDirty, index + 1])])
        }
        return null
      },
    },
  }
}
