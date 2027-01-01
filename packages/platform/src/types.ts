// SPDX-License-Identifier: Apache-2.0
import type {
  AgentCallOptions,
  AgentEditQueuePort,
  AgentHostPort,
  AgentTrackPort,
  AgentSurface,
  AgentWriterPort,
  NavigateTarget,
} from './agent'
import type { ExportSettings } from './export-settings'
import type { FontEmbedSetting, FontEmbedState } from './font-embed'
import type { DirectoryHandleLike } from './directory-handle'
import type { NewerFormat } from './newer-format'
import type { FrontSignal } from './front'
import type { Framework } from './github-place'
import type { BrowserFileHandle, RecentFile } from './storage-types'
export type * from './agent-host'
export type * from './storage-types'

export type EditorKind =
  | 'docs'
  | 'sheets'
  | 'slides'
  | 'pdf'
  | 'design'
  | 'code'
  | 'music'
  | 'image'
  | 'svg'
  | 'audio'
  | 'subtitles'
  // viewers (docs/spec/viewers.md, Kinds)
  | 'ebook'
  | 'archive'
  | 'font'
  | 'email'
  | 'calendar'
  | 'notebook'
  | 'video'
  | 'model'
  | 'paged'
  | 'cad'
  // the 3D editor (docs/spec/scene3d.md)
  | 'scene3d'
  // a file nothing else opens, shown as hex (docs/spec/conversions.md, Unknown files)
  | 'hex'

/**
 * What the next Save of a document asks before it writes over its file (docs/spec/shell.md, Save
 * state); a recovery copy and the session keep it, so a restored tab asks too.
 */
export interface SaveQuestions {
  /**
   * Where to save. `opened`: only because of what its editor opened, which is not all of the file
   * (rebuilt as it opened, a newer GladOffice's, a recovery copy that lacks some of it or that no
   * save check passed: Docs' Word field guard, docs/spec/docs-source-roundtrip.md). `true`: the
   * file cannot follow a rename, or storage did not record where a Save As went.
   */
  saveAsFirst?: true | 'opened'
  /**
   * Whether to end the signature: the file is protected with a password and signed inside, which
   * its recovery copy no longer is (docs/spec/conversions.md, 11).
   */
  signedInside?: true
  /** Whether the version of this time, which Restore opened, replaces the file (git-folder.md) */
  restoredFrom?: string | undefined
  /**
   * Nothing: the digest of what a save wrote though storage kept no record of it. A restored tab
   * whose stored copy is still the older one is unsaved, and says that its file changed.
   */
  unrecorded?: string | undefined
}

/** IDs are opaque browser-local references. They are never operating-system paths. */
export interface OfficeFile extends SaveQuestions {
  id: string
  name: string
  bytes: Uint8Array
  mimeType: string
  lastModified: number
  /**
   * `folder` when the file was read from or last written to a package folder (a `.glad`,
   * `.gladdoc` or `.gladsheet` folder): its bytes are the ZIP form, and Save as type starts on
   * the folder type (docs/spec/gladdoc.md, Folder form). Absent for a file.
   */
  form?: 'folder'
  /**
   * A recovery copy in a fuller format than its file's: restored as a new document of the copy's
   * own format, whatever the tab was named or the file opens in (docs/spec/shell.md, Restore).
   */
  asNew?: true
  /**
   * A sound's recovery copy, a WAV, that holds what its own MP3, FLAC or Opus file has beside
   * the sound, so a tab restored from it saves in place (docs/spec/audio.md, Recovery); a WAV
   * copy without it (an older version's) never does so unasked.
   */
  keepsTags?: true
  /**
   * A recovery copy's: the digest of the file its edits were made on, so that a file changed on
   * disk is not taken for it after a restart (docs/spec/shell.md, A file changed on disk).
   */
  base?: string
}

/** What a linked tab writes back to (docs/spec/shell.md, Linked tabs). */
export interface EditorLink {
  /** what the chip and the title name, e.g. the picture's name */
  label: string
  /** writes the saved file back; 'gone' when the target no longer exists */
  save(file: OfficeFile): Promise<'saved' | 'gone'>
  /** the file carries changes the document does not have yet: the tab opens unsaved */
  unsaved?: boolean
}

export interface EditorContext {
  /** Shell-minted mount identity; absence leaves the editor agent disabled. */
  agentSessionId?: string
  /** Optional explicit-action agent host; no saving or arbitrary platform access. */
  agentHost?: AgentHostPort
  /** Optional credential-free Docs writer channel to the trusted shell. */
  agentWriter?: AgentWriterPort
  file?: OfficeFile
  platform: Platform
  /** The shell's UI language, one of the @gladoffice/i18n language codes. */
  lang: string
  /** For a new document: start from this template id (editors with a template library). */
  template?: string
  /**
   * The language to open `template` in, chosen in its preview: one of its translations or
   * its own language. Without it, the template opens in `lang` when it has that.
   */
  templateLang?: string
  /**
   * The document changed: `rev` is its revision, 0 as opened, one more for every change the
   * user or an agent makes, an undo and a redo included, never back (docs/spec/shell.md,
   * Save state). An editor that reports revisions answers every capture with its `rev`.
   */
  onEdit?(rev: number): void
  /** Legacy, until every editor reports `onEdit`: a change; a clean report is ignored. */
  onDirty(dirty: boolean): void
  /**
   * The editor reopened the tab's file and dropped every edit (Sheets' Reopen as…): the
   * document is its file again (docs/spec/shell.md, Save state).
   */
  onReverted?(): void
  /**
   * The document's name. `named`: it has just taken a real name, as an untitled design does
   * when it takes a template in place; an untitled tab then takes it (shell.md, Names).
   */
  onTitle(title: string, named?: boolean): void
  /**
   * A design editor's kind of document, as it opens and whenever it changes: the shell's
   * tab shows that kind's tile (docs/spec/shell.md, Kind colours).
   */
  onDocKind?(kind: NonNullable<DesignBlank['kind']>): void
  /** `EditorHandle.saveFormats` changed with the document (docs/spec/shell.md, Save as type). */
  onSaveFormats?(formats: SaveFormat[]): void
  /**
   * Whether the document makes sound in the page now, reported when it changes: the
   * shell's tab shows a speaker (docs/spec/shell.md, Tabs › Playing). With `detail`, the
   * editor takes the tab's commands (`EditorHandle.playback`; shell.md, Playback control
   * on the tab); report through `playbackReporter` (`@gladoffice/platform/playback`).
   */
  onPlaying?(playing: boolean, detail?: PlaybackDetail): void
  /**
   * Whether the editor offers annotate mode now and whether it is on, reported when either
   * changes: the dock's composer shows Annotate (docs/spec/ai.md, Annotate for AI).
   */
  onAnnotate?(state: AnnotateReport): void
  /**
   * Whether the editor's tab is in front. Behind, the editor stops its rendering loops,
   * observer-driven re-layout, previews and idle prefetch, and keeps autosave, running
   * exports and playing sound (docs/spec/shell.md, Background tabs rest).
   */
  front?: FrontSignal
  /**
   * Aborted when the tab closes, also before `mountEditor` has answered: a long opening stops
   * and rejects, and the shell reports nothing.
   */
  closed?: AbortSignal
  /**
   * A long action runs that closing the tab would stop (an export): what closing stops,
   * as a sentence in the user's language; null when it ends. Closing the tab then asks
   * first (docs/spec/shell.md, Long actions › Closing never cancels silently).
   */
  onBusy?(message: string | null): void
  /**
   * The tab has something to save before the editor's first edit, though it opened with
   * a file: a copy whose file exists nowhere yet (a library piece) or one the shell
   * already counts as unsaved. Quick access's Save starts enabled (docs/spec/shell.md).
   */
  unsaved?: boolean
  /**
   * The tab is named after a file of its own (an opened or saved file), also when `unsaved`
   * (restored with unsaved edits after a crash): it keeps that file's name (docs/spec/shell.md,
   * Header › Tabs › Names).
   */
  named?: boolean
  /**
   * The user chose this editor or viewer for the file themselves (Open a file as hex), so
   * it is no fallback for a format nothing else opens (docs/spec/conversions.md, Unknown files).
   */
  chosen?: boolean
  /**
   * Opened out of sight only to be written in another format (docs/spec/conversions.md, 10.3):
   * nothing is saved back into the file.
   */
  conversion?: boolean
  /** The tab's Save writes back into another tab's document (docs/spec/shell.md, Linked tabs). */
  linked?: boolean
  /** Ask the shell to run a file command (the File menu of an in-page editor). */
  request?(
    command:
      | 'save'
      | 'save-as'
      | 'open'
      /** Open, the first file in this tab's place while it is still blank (a start card) */
      | 'open-here'
      | 'music-library'
      | 'rename'
      | 'new'
      | 'new-from-template'
      | 'version-history'
      | 'open-folder',
  ): void
  /**
   * Before a file's own script runs, which may hang the page: every tab's unsaved work goes to
   * its recovery copy. False, with a notice, when one's could not; in-page editors only.
   */
  keepWork?(): Promise<boolean>
  /**
   * Open a new, unsaved document the editor derived from this one (e.g. a resized copy).
   * `background`: an AI output opens without taking the user away from the conversation.
   * `untitled`: a new document that is "Untitled …" of its kind, never the file's name (a
   * template's New file; docs/spec/shell.md, Names never come from a template).
   * `late`: an item that could not go in, opening late (libraries.md, 3): shown only while a
   * tab or Home is what the page shows, else in the background.
   */
  openNew?(
    file: OfficeFile,
    options?: { background?: boolean; untitled?: boolean; late?: boolean },
  ): void
  /**
   * Whether the shell opens a file of this name and type in one of its editors or viewers,
   * judged without its bytes (an archive entry or an email attachment offers Open only then).
   */
  canOpen?(name: string, mimeType?: string): boolean
  /**
   * Open one of the shell's libraries over this editor (docs/spec/libraries.md, 2, 3 and 5):
   * in its New file mode (`new` this tab: a chosen item takes an empty tab's place, else
   * opens in a new tab) or, with `insert`, to insert the chosen item here
   * (`insertLibraryItem`).
   */
  openLibrary?(library: LibraryId, options?: LibraryOpenOptions): void
  /**
   * The address `openLibrary` opens for the picture, SVG asset or sound library (an editor's
   * link to it: `<a href>` with `plainClick`, docs/spec/shell.md, Links to routes); in-page
   * editors only.
   */
  libraryHref?(library: 'pictures' | 'svg-assets' | 'sounds', options?: LibraryOpenOptions): string
  /**
   * Open a part of this document (a picture, a page's music) in a new tab of its kind
   * whose Save writes back here (docs/spec/shell.md, Linked tabs).
   */
  openLinked?(file: OfficeFile, link: EditorLink): void
  /**
   * Save an export (a PNG, a zip…) through the shell: the save picker, a download or
   * the desktop dialog. True once written; false if the user closed the dialog.
   * `notices` (what the format could not keep) are shown once it is written.
   */
  exportFile(file: OfficeFile & { notices?: string[] }): Promise<boolean>
  /**
   * Lay out a Word, Excel or PowerPoint file (any format Docs, Sheets or Slides opens) in its
   * own editor, out of sight, and hand back that editor's PDF export (docs/spec/editors.md,
   * PDF ribbon and adding pages). Rejects with an Error whose message is already in the
   * user's language; an aborted signal rejects with a DOMException named AbortError.
   */
  convertToPdf?(
    file: OfficeFile,
    options?: { signal?: AbortSignal; onProgress?(done: number, total: number): void },
  ): Promise<OfficeFile>
  /**
   * A table as an animated chart film (docs/spec/data-film.md): the bytes of a new video
   * document, its values written by the Region. The code that draws it loads on first use.
   * With the bytes of an `earlier` one, that film with its chart drawn again.
   */
  chartFilm?(
    table: {
      names: string[]
      periods: string[]
      values: (number | null)[][]
      unit?: { prefix?: string; suffix?: string; percent?: boolean; decimals?: number }
      title?: string
    },
    options: {
      kind: 'race' | 'columns' | 'line' | 'ring'
      style?: 'isotype' | 'swiss' | 'editorial' | 'dark-tech' | 'chalkboard'
      title: string
      seconds: number
      portrait: boolean
      rest: string
    },
    earlier?: Uint8Array,
  ): Promise<Uint8Array>
  /** What a chart film was made with; null for any other file. */
  readChartFilm?(file: Uint8Array): Promise<{
    kind: 'race' | 'columns' | 'line' | 'ring'
    style: 'isotype' | 'swiss' | 'editorial' | 'dark-tech' | 'chalkboard'
    title: string
    seconds: number
    portrait: boolean
  } | null>
  /** A new PDF tab made from these files: Home's PDF card took a drop. */
  sources?: OfficeFile[]
  /** Without a file or template: the canvas of a new design (Home's Website & App card). */
  blank?: DesignBlank
  /** What a `.pptx` import found, for the shell's strip above the editor. */
  onImportReport?(summary: ImportSummary): void
  /**
   * The opened file must not be saved over: the tab's first Save asks where, as Save As
   * does (a `.gladmusic`, `.gladdoc` or `.gladsheet` of a newer minor version, opened
   * read-only; docs/spec/shell.md).
   */
  onSaveAsFirst?(): void
  /** The package inside a password-protected file is signed, which the shell cannot see. */
  onSigned?(): void
  /**
   * The editor opened the file as a new copy in another format (Sheets' `.xlsx` of an
   * `.xlsb`): the opened file is not the tab's own, so a Save As in another format takes the
   * written file, an export format's excepted (docs/spec/shell.md, Save as type).
   */
  onOpenedAsCopy?(): void
  /**
   * The opened file was made with a newer GladOffice (a higher major) and the editor opened
   * what it reads of it read-only (an SVG's drawing, a 3D scene's geometry): the shell shows
   * the newer-file notice and makes the first Save a Save As (docs/spec/shell.md, A file of
   * a newer version). An editor that cannot open such a file throws `NewerFormatError`.
   */
  onNewerFormat?(newer: NewerFormat): void
  /**
   * The fonts the opened file names that draw here in another face, for the shell's font
   * notice (docs/spec/fonts.md, Font substitution notice). Sent once per open.
   */
  onFontReport?(fonts: FontSubstitution[]): void
  /**
   * A HyperFrames composition the editor opened as a new video (docs/spec/video.md, 5,
   * Import): what the import left out, for the shell's notice.
   */
  onCompositionNotes?(notes: CompositionImportNote[]): void
  /**
   * While opening, the editor shows its own progress (a file converting, with Cancel):
   * true lifts the shell's loading screen so it does not cover it, false restores it.
   */
  onOpeningProgress?(shown: boolean): void
  /**
   * The editor mounted while its file was still loading, and the file then failed to
   * open: the shell shows the tab's failure panel with this message, already in the
   * user's language. The editor has released itself and saves nothing.
   */
  /** `limit`: a known browser limit, not a fault (`BrowserLimitError`; shell.md, Opening) */
  onOpenFailed?(message: string, limit?: boolean): void
}

/** A `.pptx` import's findings (codes from docs/spec/pptx-mapping.md). */
export interface ImportSummary {
  /** what the editor cannot edit yet: shown as a picture or placeholder, kept on save */
  compat: Array<{ code: string; slide: number }>
  /** what Slides shows differently */
  items: Array<{ code: string; severity: 'info' | 'approx' | 'lost'; slide: number; count: number }>
  /** the product a converted file came from; absent for PowerPoint (and .odp) files */
  source?: 'Keynote' | 'Visio' | 'Publisher'
  /**
   * a `.glad` of a newer minor version: it opened with the fields this version does not know
   * dropped, and stays read-only until Save As (docs/spec/editors/design.md, Forward safety)
   */
  newer?: { schema: number; minor: number }
}

/** A font the document names, drawn here with another face (docs/spec/fonts.md). */
export interface FontSubstitution {
  /** the name the document stores */
  family: string
  /** the face that draws it; null when the browser picks one itself */
  face: string | null
  /** metric-compatible: the same advance widths, so the layout is unchanged */
  sameWidths: boolean
}

/** One thing a HyperFrames import left out (the artboard's `ImportNote`). */
export type CompositionImportNote =
  | { kind: 'script'; gsap: boolean }
  | { kind: 'lottie'; name: string }
  | { kind: 'unsupported'; name: string; what: string }
  | { kind: 'canvas'; name: string }
  | { kind: 'remote'; count: number }
  | { kind: 'cut'; name: string }

/** Size, name and kind of a new blank design. */
export interface DesignBlank {
  width: number
  height: number
  name?: string
  kind?: 'deck' | 'site' | 'app' | 'design' | 'video'
  /** a visual style the blank starts in (shell.md, Deep links: Start blank in a style) */
  style?: string
  /** a new website with articles, to be published as this project (site-content.md, 1) */
  project?: Framework
}

export interface EditorSaveOptions {
  /** Recovery capture only; false or omission identifies a user save. */
  background?: boolean
  /** With `background`: storage had no room for the last copy; the smallest the editor makes. */
  small?: true
  /** A user Save As in this format (a `SaveFormat.id`); omission keeps the current one. */
  format?: string
  /**
   * `format` was not chosen: a plain Save names the tab's own format, as its recovery copy is
   * in another one, which the editor may have opened (docs/spec/shell.md, Restore).
   */
  ownFormat?: true
  /**
   * An AI's save or export (docs/spec/agent-rpc.md, No editor dialog on an AI save): the
   * editor asks nothing and takes the values used last, or its defaults.
   */
  agent?: boolean
  /**
   * The values a Save As dialog would ask for, chosen beforehand (Batch convert;
   * docs/spec/conversions.md 10.3): the picture quality (1–100) or the sound bitrate in
   * kbit/s. The editor uses a value its format has and ignores the rest.
   */
  settings?: { quality?: number; bitrate?: number }
  /**
   * The font embedding the user chose in Save As (docs/spec/font-embedding.md, 2): the
   * editor stores it in the document before it encodes. Omitted: the stored setting.
   */
  fonts?: FontEmbedSetting
  /**
   * Bytes for somewhere other than the document's own file (an AI's delivery, Duplicate,
   * Hidden data): an editor leaves the user's open dialog alone.
   */
  copy?: boolean
  /**
   * A slow step (a format conversion downloading, starting or running) is still moving;
   * each call restarts the shell's capture timeout, so only a stalled save times out.
   */
  onProgress?(): void
}

/** What `EditorHandle.save` returns: the captured file, and what to tell the user about it. */
export interface EditorCapture extends OfficeFile {
  /**
   * The revision these bytes hold, read with the committed document in one synchronous step
   * before the editor awaits anything (docs/spec/shell.md, Save state); editors on `onEdit`.
   */
  rev?: number
  /** An editor's loss dialog chose this advertised Save As format before capture. */
  saveAsFormat?: string
  /**
   * A Save As in another format: what that format changed (macros removed, lossy
   * conversion, converter warnings), already in the user's language, for the shell to
   * show once the file is written; the editor's own status may not outlive the save.
   */
  notices?: string[]
  /** Chosen families left out by this save's embedding pass (font-embedding.md, 4). */
  unembedded?: string[]
  /**
   * A sound file written with Info: the fields its format could not hold, left out, named
   * (docs/format/gladaudio.md, One save rule). A live save or export returns them to the
   * caller as `infoDropped`.
   */
  infoDropped?: string[]
  /**
   * A user save of a Slides, Design, Website & App or Video document: its first page's
   * title text, which the shell suggests as the name while the document still has its
   * default one (docs/spec/shell.md, First save suggests the first page's title).
   */
  firstTitle?: string
}

/** A file type an editor can write on Save As (docs/spec/shell.md, Save as type). */
export interface SaveFormat {
  /** e.g. 'docx' or 'md'; the shell's label is `saveFormat_<id>` */
  id: string
  /** extensions without the dot; the first names the saved file */
  extensions: string[]
  mimeType: string
  /** what the chooser says before saving: macros removed, quality or formatting lost (by the
   * MIME type's family: picture, sound, video, else a document's text), converted */
  notice?: 'macros' | 'lossy' | 'converter'
  /**
   * the type also drops the document's macros: the chooser shows the macros caution after its
   * own notice (a `.docm` as `.odt`; docs/spec/conversions.md, 11)
   */
  macros?: true
  /** set by the shell on every type of an edited signed file: its caution comes last */
  signed?: true
  /** written as a copy: the tab keeps its file, name, format and saved state (an icon too small for the picture) */
  export?: true
  /**
   * the package written as a folder (docs/spec/gladdoc.md, Folder form): the shell lists it
   * only where `files.canSaveFolders()` and saves with `SaveOptions.folder`
   */
  folder?: true
  /** the format embeds fonts: Save As shows the Embed fonts row (docs/spec/font-embedding.md, 2) */
  fonts?: true
  /**
   * the editor's own project, which holds the whole document (`.gladaudio`): in an editor that
   * otherwise writes another format as a copy (Image, Audio, Music), a Save As in it makes the
   * written file the tab's own, without reopening (docs/spec/shell.md, Save as type; owner
   * decision, 2026-12-02)
   */
  project?: true
}

/** The shell's libraries (docs/spec/libraries.md, 1). */
export type LibraryId = 'templates' | 'pictures' | 'svg-assets' | 'sounds' | 'music'
/** Where a chosen item goes: a picture into the page's background, a sound into the effect that asked */
export type LibraryInto = 'background' | 'effect'
/** How a library is opened from an editor: `insert` to insert here, `into` a place of its own */
export interface LibraryOpenOptions {
  insert?: boolean
  into?: LibraryInto
}
/** An item a library in insert mode hands its editor (docs/spec/libraries.md, 5). */
export type LibraryInsertItem =
  /**
   * a picture's bytes and its title in the interface language (the Image editor's layer
   * name); `into: 'background'` for the page's background; `pixelated` for pixel art, placed
   * at a whole multiple of its size and drawn with nearest-neighbour pixels
   */
  | {
      library: 'pictures'
      file: OfficeFile
      name?: string
      into?: 'background'
      pixelated?: true
    }
  /** an SVG asset's file and, for a library asset, its pack (svg-asset-library.md, 13 Provenance) */
  | { library: 'svg-assets'; file: OfficeFile; pack?: string }
  /** a built-in sound (an SfxId) and its name in the interface language */
  | { library: 'sounds'; sound: string; name: string; into?: 'effect' }
  /**
   * a template of the tab's own editor and the language its preview chose (a code of its
   * Language list): the editor asks how to use it, as its Templates panel does
   */
  | { library: 'templates'; id: string; lang: string }

/** What an editor reports with `onAnnotate` (docs/spec/ai.md, Annotate for AI). */
export interface AnnotateReport {
  /** an AI is reachable and the editor's view takes marks (not Slide Master view) */
  offered: boolean
  /** annotate mode is on */
  active: boolean
}

/**
 * What an editor that controls its playback reports with `onPlaying` (docs/spec/shell.md,
 * Playback control on the tab). Times are in seconds.
 */
export interface PlaybackDetail {
  /** stopped part-way: Play goes on from `position` */
  paused?: boolean
  position?: number
  /** the whole length; absent when unknown */
  length?: number
  /** whether the `seek` command works */
  seekable?: boolean
}

/** A command from the tab's playback control (`EditorHandle.playback`). */
export type PlaybackCommand =
  { action: 'play' | 'pause' | 'stop' } | { action: 'seek'; /** seconds */ position: number }

/**
 * The synchronous last step of a library insert (libraries.md, 3): true when it went in.
 * `cancel`, when the preparation changed editor state of its own (a PDF's edit session), puts
 * it back when the step does not run or does not take the item.
 */
export type LibraryApply = (() => boolean) & { cancel?: () => void }

export interface EditorHandle {
  /**
   * The tab's playback control (docs/spec/shell.md, Playback control on the tab): only
   * editors that report `onPlaying` with a detail get commands.
   */
  playback?(command: PlaybackCommand): void
  /** Optional, guarded editor operations for the shared explicit-action agent. */
  agent?: AgentSurface
  /** The editor's batch edit queue for the shared agent panel (Docs). */
  readonly agentQueue?: AgentEditQueuePort
  /** Drop one captured agent selection the shell no longer holds; unknown IDs are ignored. */
  releaseAgentSelection?(selectionId: string): void
  /** Follow a citation link from an agent answer (docnav:// or sheetnav://); others are ignored. */
  navigateAgentLink?(href: string): void
  /** Whether AI edits become tracked revisions (Docs). */
  readonly agentTrack?: AgentTrackPort
  save(options?: EditorSaveOptions): Promise<EditorCapture>
  /**
   * A save waits for the recovery copy being captured: an editor whose capture can stop early
   * ends it as cancelled (docs/spec/quality.md, Saves and opens off the page; Docs).
   */
  stopRecoveryCopy?(): void
  /** The formats Save As offers, the current one included; omitted = only the current one. */
  saveFormats?(): SaveFormat[]
  /**
   * The fonts the document uses with their embedding status, and its stored setting, for
   * the Save As row (docs/spec/font-embedding.md, 2) and its question about fonts that will
   * be replaced (10): Sheets gives it for the question only.
   */
  fontEmbedding?(): Promise<FontEmbedState>
  /**
   * Open File › Document properties, Info first (Inspect document's Edit…;
   * docs/spec/document-info.md, Editors). Docs, Sheets and Slides.
   */
  documentProperties?(): void
  /**
   * The shell wrote the file, perhaps under a new name (Save As); `rev`, the revision its
   * capture held, is the step of the history now saved (docs/spec/shell.md, Save state).
   */
  saved?(file: OfficeFile, rev?: number): void
  /**
   * The tab's link to its host was dropped (the host closed): what it last saved into the host
   * exists nowhere now, so the editor shows unsaved until a Save (shell.md, Linked tabs).
   */
  detached?(): void
  /**
   * The extensions the editor's own compare takes (Docs' Compare, PDF's Compare): Version
   * history offers Compare for a version of one of these (docs/spec/version-history.md).
   */
  compareExtensions?(): string[]
  /** Open the editor's compare with this file in place of a picked one. */
  compareWith?(file: OfficeFile): void
  /**
   * The user renamed the document's tab: its name without the extension
   * (docs/spec/shell.md, Header › Tabs › Names). Not an edit: no undo step, not unsaved.
   */
  rename?(name: string): void
  /**
   * The file is edited in another window, or no longer (docs/spec/shell.md, Same file in
   * several windows): block edits with the editor's own read-only mode. Viewing, scrolling
   * and copying stay; the shell refuses saves itself.
   */
  setReadOnly?(readOnly: boolean): void
  dispose(): void
  focus?(): void
  /**
   * Prepare an item a library opened in insert mode chose (libraries.md, 3 and 5): all slow
   * work, changing nothing, then answer the synchronous step that checks the editor can still
   * take it (Read Mode, permissions, still open) and inserts it as one undoable step. The
   * shell runs that step only while the file is writable (`deliverLibraryItem`,
   * `@gladoffice/platform/library-insert`). `false`, or a step answering false: it could not,
   * and the shell opens the item as a new file with a notice, never dropping it.
   */
  insertLibraryItem?(item: LibraryInsertItem): LibraryApply | false | Promise<LibraryApply | false>
  /** Live language switch (an @gladoffice/i18n code); the page is never reloaded. */
  setLang?(lang: string): void
  setTheme?(theme: 'light' | 'dark'): void
  /** `pictures`: the configured model reads pictures (docs/spec/ai.md, Pictures). */
  setAi?(available: boolean, pictures?: boolean): void
  /** The outside AIs connected through the browser bridge, by name (docs/spec/ai.md, Annotate for AI). */
  setOutsideAi?(names: string[]): void
  /** Turn annotate mode on or off: the dock's Annotate (docs/spec/ai.md, Annotate for AI). */
  annotate?(): void
  /**
   * The editor's own Undo and Redo, as its toolbar runs them (docs/spec/agent-rpc.md,
   * Workspace control); false when there was nothing to undo or redo.
   */
  undo?(): boolean | Promise<boolean>
  redo?(): boolean | Promise<boolean>
  /** Move to a page, slide, line, cell or block; false when the document has no such place. */
  navigate?(target: NavigateTarget): boolean | Promise<boolean>
  /** Formats the editor exports beyond its Save As formats (a deck's PDF, page images). */
  exportFormats?(): SaveFormat[]
  /**
   * The export in one of `exportFormats`, written nowhere: the shell decides where it
   * goes. A long export reports progress (per page), which keeps the request alive.
   * `settings` are a dialog export's options (Batch convert; conversions.md 10.7): the
   * editor takes what fits its format and its defaults (`exportSettingsFor`) for the rest.
   * `notices`: what the caller should know about the file (a workbook's formulas still
   * calculating when its PDF was laid out). `pictureTexts`: the texts of a PDF that are in its
   * page pictures only, where search does not find them; of a workbook given sheet by sheet,
   * for each sheet's own pages.
   */
  exportAs?(
    format: string,
    options?: AgentCallOptions & { settings?: ExportSettings },
  ): Promise<OfficeFile & { infoDropped?: string[]; notices?: string[]; pictureTexts?: string[] }>
}

export interface OpenOptions {
  accept?: string[]
  multiple?: boolean
  /**
   * False for a file an editor uses rather than opens (a picture, an attachment, a merge
   * source): it is read but never stored, so it never becomes a recent file.
   */
  record?: boolean
}
export interface SaveOptions {
  saveAs?: boolean
  /**
   * Save As writes the package (a ZIP with a stored `mimetype`) as a folder the user picks
   * (docs/spec/gladdoc.md, Folder form); later saves follow the tab's handle.
   */
  folder?: boolean
  /**
   * A package folder was written: its entries as the folder holds them now, kept CRLF line
   * ends included, for the caller to commit and drop (docs/spec/git-folder.md); nothing
   * keeps them.
   */
  onEntries?(entries: ReadonlyMap<string, Uint8Array>): void
  /**
   * The chosen format's extensions: the picker offers only these, and a picked name
   * with another extension is rejected before anything is written.
   */
  extensions?: string[]
  /**
   * The save picker is about to open: the user chooses now, so the shell shows no busy
   * ring (docs/spec/shell.md, Saving shows on the tab).
   */
  onPick?(): void
  /**
   * The folder picked holds a package folder of this `name` already: true writes into it, false
   * or no answerer cancels the save (docs/spec/gladdoc.md, Folder form).
   */
  replaceFolder?: (name: string) => Promise<boolean>
  /**
   * The target is known and the bytes are about to be written (or downloaded). `own`: over the
   * document's own file, without a pick; throwing then leaves it as it is.
   */
  onWrite?(own: boolean): void
  /**
   * The id of the file a copy is made from (Save As another format): the desktop dialog
   * starts in that file's folder, the copy having an id of its own (docs/spec/desktop.md,
   * Dialog start folder).
   */
  startFrom?: string
  /**
   * The file as the tab last read or wrote it, null when that is not known: a plain Save over
   * any other content fails with `changed-on-disk` (docs/spec/shell.md, A file changed on
   * disk). Without it the stored copy counts.
   */
  base?: Uint8Array | null
  /** where a Save As goes, in place of the save picker: a file in the cloud (cloud-storage.md) */
  target?: BrowserFileHandle
  /** an AI's save: refused for a file in the cloud or a website's, which only the user sends */
  agent?: true
  /** the user chose to replace the file as it is on disk now */
  replace?: true
  /** the recovery copies this save makes obsolete: they go as the saved file is recorded, never before */
  obsolete?: OfficeFile[]
}
export type RenameOutcome = 'renamed' | 'save-as' | 'none'
export interface SaveResult {
  file: OfficeFile
  /** Download means the browser download was requested, not that disk persistence was verified. */
  method: 'file-system' | 'download'
  persistedLocally: boolean
  /** The save picker failed to open, so the file was downloaded (docs/spec/shell.md, Saving). */
  pickerFailed?: true
  /** The user picked where it went (Save As, or a Save with no file to write yet). */
  picked?: true
}
/** How an export went: `picker-failed` is a download after the save picker failed to open. */
export type ExportMethod = SaveResult['method'] | 'picker-failed'

/** A confirm dialog's title and go-on button, where OK would not say what happens. */
export interface ConfirmLabels {
  title?: string
  confirm?: string
  /** the replaced fonts it asks about: agreed to once per open document (font-embedding.md, 10) */
  fonts?: string[]
}

export interface Platform {
  files: {
    open(options?: OpenOptions): Promise<OfficeFile[]>
    fromFile(file: File): Promise<OfficeFile>
    /** Files the operating system handed over (PWA file handler, desktop file association). */
    /** a package folder's handle opens as the package's ZIP bytes (gladdoc.md, Folder form) */
    openHandles(handles: (BrowserFileHandle | DirectoryHandleLike)[]): Promise<OfficeFile[]>
    /** whether Save As can write a package folder (`SaveOptions.folder`) */
    canSaveFolders?(): boolean
    /**
     * File › Open folder… (the desktop app; docs/spec/shell.md, New and Open with): the picked
     * package folder as its ZIP bytes, recorded like an opened file; none when the dialog
     * closes; `not-a-package` for any other folder.
     */
    openFolder?(): Promise<OfficeFile[]>
    /**
     * Code & Text's project folder (docs/spec/editors/code-text.md, Project folder): a folder
     * to read and write, through the File System Access picker or the desktop app's dialog;
     * null when the dialog closes. Only where `canSaveFolders()` says a folder can be picked.
     */
    pickProjectFolder?(): Promise<DirectoryHandleLike | null>
    /** The project folder kept for the next visit (a stored handle; the desktop app keeps
     * its path), or null to forget it. */
    rememberProjectFolder?(handle: DirectoryHandleLike | null): Promise<void>
    /** The kept project folder; `granted` false while the browser must ask again, which
     * needs the user's click. */
    recallProjectFolder?(): Promise<{ handle: DirectoryHandleLike; granted: boolean } | null>
    save(file: OfficeFile, options?: SaveOptions): Promise<OfficeFile>
    /**
     * Write an export (a PNG, a zip…) where the user picks, or download it; never a recent
     * file. A picked name must keep the export's extension, plain text included.
     */
    export(file: OfficeFile): Promise<ExportMethod>
    /**
     * A stored file. `ask`: the user opens it; one kept on disk only may ask for permission, says
     * why it cannot be read, and is stored again. `ask` and `disk`: as on disk now, if readable
     * unasked, else the copy. `quick` (`ask` too): not waiting for a drive that never answers.
     * `signal` ends an `ask` that reads for long: what it then gives is not to be used.
     * `agent`: an AI opens it, so a file in the cloud is not asked for (cloud-storage.md).
     */
    get(
      id: string,
      options?: {
        ask?: boolean
        disk?: boolean
        quick?: boolean
        agent?: boolean | undefined
        signal?: AbortSignal | undefined
      },
    ): Promise<OfficeFile | undefined>
    /** Whether `get` gave this stored copy because the file itself could not be read. */
    isUnreadCopy?(file: OfficeFile): boolean
    /** Whether this file was read from a folder whose last save was cut off (gladdoc.md). */
    isCutOff?(file: OfficeFile): boolean
    /**
     * A tab restored from the last session takes its file's stored handle back, so `path`
     * knows it (a git folder's history; docs/spec/git-folder.md). Whether it has one.
     */
    recall?(id: string): Promise<boolean>
    /**
     * Every stored file, last opened first, without its bytes (docs/spec/shell.md, Recent files).
     * `soFar` gets the files known already while an older app's still need their record; the
     * next one is read once it has settled.
     */
    recent(soFar?: (files: RecentFile[]) => void | Promise<void>): Promise<RecentFile[]>
    /**
     * Why an opened file's copy is not kept: browser storage is full. The file is open all the
     * same, but is a recent file only if it has a handle (docs/spec/shell.md, Recent files).
     */
    notKept?(id: string): Error | undefined
    /**
     * Drop the oldest stored copies until `bytes` hold the rest: none of `inUse`, none with
     * unsaved work, none that may be the only copy (docs/spec/shell.md, Recent files).
     */
    limitCopies?(bytes: number, inUse: ReadonlySet<string>): Promise<void>
    /** Remove what an older app's tab left of large files it removed (docs/spec/quality.md). */
    sweep?(): Promise<void>
    /** Drop files from the recent list, with the copies and handles kept for them. */
    forget(ids: string[]): Promise<void>
    /** How the save of `id` went; read once: the result, a full copy of the bytes, is dropped */
    lastSaveResult(id: string): SaveResult | undefined
    /**
     * Rename a stored file (docs/spec/shell.md, Header › Tabs › Names): `save-as` when it
     * has a file on disk, which keeps its name (the next save should ask where), `renamed` when
     * that file has the new name (the desktop app), `none`
     * when it has none. Recent files show the new name in either case.
     */
    rename?(id: string, name: string): Promise<RenameOutcome>
    /**
     * The desktop app: a package's file, still at `path`, becomes the folder of `files` under the same name
     * (docs/spec/git-folder.md, From a file to its folder), if it still holds the entry `''`.
     * False, and nothing changed, where the file system cannot do that in one step.
     */
    toFolder?(id: string, path: string, files: ReadonlyMap<string, Uint8Array>): Promise<boolean>
    /**
     * The real path a file's handle holds: in the desktop app, whose pickers and launch
     * files give real paths; undefined in a browser (docs/spec/agent-connector.md, Open files).
     */
    path?(id: string): string | undefined
    /**
     * A reader of the file's bytes as they are on disk now, through the handle this session
     * holds for it; undefined when it holds none it can read (a download, a dropped file, a
     * write-only document). Code & Text's Compare with file on disk (editors/code-text.md).
     */
    diskReader?(id: string): (() => Promise<Uint8Array>) | undefined
  }
  settings: {
    get<T>(key: string, fallback: T): Promise<T>
    set<T>(key: string, value: T): Promise<void>
  }
  autosave: {
    put(file: OfficeFile): Promise<void>
    get(id: string): Promise<OfficeFile | undefined>
    /** fails when one cannot be read, unless `unreadable` takes it: the others are listed then */
    list(unreadable?: (id: string, error: unknown) => void): Promise<OfficeFile[]>
    remove(id: string, ifFileEquals?: OfficeFile): Promise<void>
  }
  dialogs: {
    /** `labels.confirm`: the go-on button, OK when absent */
    confirm(message: string, labels?: ConfirmLabels): Promise<boolean>
    /** `title` stays in view above a long message (Music's Conversion report) */
    alert(message: string, title?: string): Promise<void>
  }
  /**
   * The operating system's keychain, in the desktop and mobile apps only (their editor
   * frames included; absent in a browser; on Android a Keystore-encrypted store). The
   * AI settings keep a remembered configuration there instead of IndexedDB.
   */
  keychain?: PlatformKeychain
  /**
   * In the desktop and mobile apps only (their editor frames included): `fetch` sent by the app itself,
   * so browser CORS and the webview's CSP do not apply. POST with a text or byte body only:
   * AI providers and decisions, PDF timestamps (docs/spec/desktop-network.md).
   */
  network?: { fetch: typeof fetch }
  /**
   * Which GladOffice app hosts the page, its editor frames included: the desktop app, or
   * the mobile app (docs/spec/mobile.md), which has the keychain and `network` but no
   * native file dialogs and no bridge endpoint. Absent in a browser.
   */
  app?: PlatformApp
  /** Git folders, in the desktop app only (docs/spec/git-folder.md). */
  gitFolder?: GitFolderHost
}

export type PlatformApp = 'desktop' | 'mobile'

/** A version of a document in a git folder: a commit that changed its path. */
export interface GitVersion {
  id: string
  /** milliseconds since 1970 */
  time: number
  /** the message's first line */
  message: string
  note?: string
  /** the note is shown cut short (or not loaded): it is never edited from this text */
  noteCut?: true
}

/** What a version changed against the one before it, by entry name (`''`: a single file). */
export interface GitComparison {
  added: string[]
  changed: string[]
  removed: string[]
}

/**
 * The desktop app's git folders (docs/spec/git-folder.md, Code): every call names a document
 * by its path, which must be in a folder turned on.
 */
export interface GitFolderHost {
  /** the folders turned on */
  folders(): Promise<string[]>
  /** the folder dialog, starting in the folder that holds `document`; the folder picked (and
   * granted), or null */
  pickFolder(document: string): Promise<string | null>
  /** turn on `folder`, which holds `document`; the repository's working folder */
  enable(folder: string, document: string): Promise<string>
  /** stop keeping history for the folder that holds `path`; its history stays */
  disable(path: string): Promise<string | null>
  /** the folder turned on that holds `path`, or null */
  folderOf(path: string): Promise<string | null>
  /** the entries of a save's files (by entry name, `''` for a single file) that differ from
   * the last version */
  changes(path: string, files: ReadonlyMap<string, Uint8Array>): Promise<string[]>
  /**
   * commit the document's path: the bytes a save produced (`files`), else what is on disk
   * (turning on); the version's id, or null when that is what the last version holds
   */
  commit(
    path: string,
    message: string,
    files?: ReadonlyMap<string, Uint8Array>,
  ): Promise<string | null>
  /** its versions, newest first */
  log(path: string): Promise<GitVersion[]>
  /**
   * its files at a version (`HEAD`: the last one), by entry name (`''` for a single file), or
   * only `entries`; refused past the package limits before anything is loaded
   */
  read(path: string, version: string, entries?: string[]): Promise<Map<string, Uint8Array>>
  compare(path: string, version: string): Promise<GitComparison>
  /** an empty note removes it */
  setNote(path: string, version: string, note: string): Promise<void>
}

/** Named entries of GladOffice's own keychain service; the app allows only known names. */
export interface PlatformKeychain {
  get(name: string): Promise<string | undefined>
  set(name: string, secret: string): Promise<void>
  /** Removing an entry that does not exist succeeds. */
  delete(name: string): Promise<void>
}
