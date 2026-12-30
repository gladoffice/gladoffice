// SPDX-License-Identifier: Apache-2.0
import type { Editor } from '@tiptap/core'
import { normalSizeOf } from '@gladoffice/docs-core/editor/para-units'
import { type StyleUpsert, nextNoteId, pendingHeadingLevel } from '@gladoffice/docx-engine'
import { readHf, setHf } from '@gladoffice/docs-core/ai/hf-access'
import { describeSection } from '@gladoffice/docs-core/ai/page-setup'
import type { DocumentStores } from './document-access'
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
import type { FileActionContext } from '../file-actions'
import type { FindPanelProps } from '../find-panel-actions'
import { settleElsewhere, sourceOf } from '../settle-elsewhere'
import type { DocsAgentReads } from './agent-surface'
import {
  draftDocsContext,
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
export function createDocsAgentStores(stores: DocumentStores): DocsAgentStorePort {
  const { getFile } = stores
  return {
    ...stores,
    read: () => accesses(stores, getFile(), false),
    info: () => getFile().docInfo,
    prepare(editor) {
      const before = stores.capture()
      const draft = draftDocsContext(getFile(), editor)
      return {
        accesses: accesses(stores, draft.context, true),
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
  stores: DocumentStores,
  file: FileActionContext,
  isolated: boolean,
): DocsAgentReads {
  const editor = file.editor!
  const quiet = () => {}
  const reviewContext: ReviewContext = {
    ...stores.getReview(),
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
  const { sections, pageSetup, hfStore, lang, texts, notes, comments } = stores.read(file)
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
      list: comments,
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
      list: notes,
      add(kind, text) {
        const list = kind === 'footnote' ? file.footnotes : file.endnotes
        const id = nextNoteId(list, file.doc?.parsed.separatorIds?.[kind])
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
      texts,
      set: (req) => setHf(hfStore, req),
    },
    extras: {
      // apply_ops { id } targets: the opened file's paragraph ids (agent-editors.md, Docs block ids)
      paraIdOf: (docxIndex) => paraIdsOf(file.doc?.parsed.blocks)(docxIndex),
      revisionSource: () => sourceOf(file),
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
      get normalSizeHalfPoints() {
        return file.doc ? normalSizeOf(file.doc.parsed) : undefined
      },
      // pending list numbering, carried by the run's store step (docs-shared-agent.md, List numbering)
      lists: {
        parsed: () => file.doc?.parsed.numbering,
        get: () => file.pendingNumbering,
        set: (next) => file.setPendingNumbering(next),
      },
      // A mode of the editor, not a document store: it switches at once, outside the
      // run's undo group, like Review › Track Changes (docs/spec/docs-shared-agent.md).
      trackChanges: { current: stores.getTrackMode, set: (on) => file.setTrackChanges(on) },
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
      ...pageSetup,
    },
  }
}
