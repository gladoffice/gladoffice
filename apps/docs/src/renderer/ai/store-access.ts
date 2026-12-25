// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { type StyleUpsert, nextNoteId, pendingHeadingLevel } from '@gladoffice/docx-engine'
import { dateLang } from '@gladoffice/docs-core/editor/hf-text'
import { hfTexts, readHf, setHf, type HfStore } from '@gladoffice/docs-core/ai/hf-access'
import { withStrips } from '@gladoffice/docs-core/editor/hf-sections'
import { effectiveSectPr } from '../effective-sect-pr'
import { applyResolvedPageSetup, describeSection } from '@gladoffice/docs-core/ai/page-setup'
import {
  insertNewBreak,
  sectionsInText,
  setNewBreak,
  storeStrips,
} from '@gladoffice/docs-core/editor/sections-in-text'
import { protectedNoteMarkBlock } from '@gladoffice/docs-core/ai/note-ops'
import { type AiStyleInfo } from '@gladoffice/docs-core/ai/style-ops'
import { paraIdLookup, type ParaIdLookup } from '@gladoffice/docs-core/ai/block-ids'
import { placesLeft } from '@gladoffice/docs-core/editor/unsettled-changes'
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
import type { FileActionContext } from '../file-actions'
import type { FindPanelProps } from '../find-panel-actions'
import { settleElsewhere, sourceOf } from '../settle-elsewhere'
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
  /** The Info chosen in this session (File › Document properties), if any. */
  info?(): unknown
  replaceElsewhere: NonNullable<FindPanelProps['replaceElsewhere']>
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
  getDeletedBreaks?: () => ReadonlySet<number> | undefined,
  getTrackMode?: () => { on: boolean; forced: boolean },
): DocsAgentStorePort {
  return {
    capture: () => captureDocsStores(getFile()),
    install: (next) => installDocsStores(getFile(), next),
    read: () => accesses(getFile(), getReview(), false, getDeletedBreaks, getTrackMode),
    info: () => getFile().docInfo,
    async replaceElsewhere(...asked) {
      const { replaceAllElsewhere } = await import('../replace-elsewhere')
      return replaceAllElsewhere(getFile, ...asked)
    },
    prepare(editor) {
      const before = captureDocsStores(getFile())
      const draft = draftDocsContext(getFile(), editor)
      return {
        accesses: accesses(draft.context, getReview(), true, getDeletedBreaks, getTrackMode),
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
  getDeletedBreaks?: () => ReadonlySet<number> | undefined,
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
  const sections = () =>
    sectionsInText(editor.state.doc, file.sections, file.doc?.parsed, getDeletedBreaks?.())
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
      read: () => readHf(hfStore),
      texts: (numbers) => hfTexts(hfStore, numbers),
      set: (req) => setHf(hfStore, req),
    },
    extras: {
      // apply_ops { id } targets: the opened file's paragraph ids (agent-editors.md, Docs block ids)
      paraIdOf: (docxIndex) => paraIdsOf(file.doc?.parsed.blocks)(docxIndex),
      placesLeft: () => (file.doc ? placesLeft(editor.state.doc, sourceOf(file)!) : []),
      settleElsewhere: async (mode) => {
        const tr = await settleElsewhere(file, mode)
        if (tr) editor.view.dispatch(tr)
        return !!tr
      },
      replaceElsewhere: async (hits, author) => {
        const { replaceElsewhere } = await import('../replace-elsewhere')
        const done = await replaceElsewhere(file, hits, author)
        if (done) editor.view.dispatch(done.tr)
        return done?.count ?? 0
      },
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
        lang: lang(),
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
      list: () =>
        sections().map(({ info, first, last }, i) => describeSection(info, i, first, last)),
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
    },
  }
}
