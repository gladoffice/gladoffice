// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { Pen } from '../utils/ink'
import { readLocalPref, writeLocalPref } from '@gladoffice/platform/local-pref'
import type { ArtboardDocument, TemplateMeta } from '../types'
import type { TalkRecorder } from '../talk/recorder.svelte'
import type { ShowStroke } from './show/tools.svelte'
import { NOTES, RAIL, shownSize, SIDE_PANEL } from './panels/paneSize'
import { provideCanvasHost } from './canvas/host'
/** Which editor dialogs / modes are open. Separate from the document store:
 * none of this is undoable or saved. */
type EditorDialog =
  | 'export'
  | 'print'
  | 'resize'
  /** a folded page's menu › Folded preview… (docs/spec/leaflets.md, Folded preview) */
  | 'fold-preview'
  | 'shortcuts'
  | 'bulk'
  | 'footer'
  | 'custom-shows'
  /** Present menu › Record… (docs/spec/editors/design-slide-tools.md, Record a talk) */
  | 'record-talk'
  | 'record-screen'
  | 'zoom-slide'
  | 'zoom-section'
  | 'equation'
  | 'remove-background'
  | 'upscale-picture'
  | 'background-music'
  | 'edit-picture'
  | 'site-settings'
  /** Export › Publish… (docs/spec/publish-site.md) */
  | 'publish-site'
  /** File › Document properties… (docs/spec/font-embedding.md, 2) */
  | 'document-properties'
  /** docs/spec/translate-document.md */
  | 'translate'
  | null

/** how the AI's export_video sets the Export dialog (docs/spec/video.md, 6); the user presses Export */
export interface ExportPreset {
  format: 'mp4' | 'webm' | 'gif' | 'hyperframes'
  /** a video's: 720, 1080 or the page's size; a GIF's: 360, 480 or 720 */
  resolution?: '360' | '480' | '720' | '1080' | 'page'
  fps?: 10 | 15 | 30 | 60
  sound?: boolean
  /** the GIF's settings when the user picks GIF (one living picture: living-photo.md, 5) */
  gif?: { resolution: '360' | '480' | '720'; fps: 10 | 15 }
}

const PAGES_KEY = 'gladoffice.artboard.pagesCollapsed'
/** a video's pages bar, folded unless shown (docs/spec/video.md, 2) */
const SCENES_KEY = 'gladoffice.video.scenesCollapsed'
/** View › Snapping on the canvas, on unless turned off (kept per user) */
const SNAP_KEY = 'gladoffice.artboard.snapping'
function readPagesCollapsed(): boolean {
  try {
    const v = localStorage.getItem(PAGES_KEY)
    if (v !== null) return v === '1'
    // small screens start with the strip folded away
    return typeof window !== 'undefined' && window.innerHeight < 720
  } catch {
    return false
  }
}

const readScenesCollapsed = (): boolean => readLocalPref(SCENES_KEY) !== '0'

class UiState {
  dialog = $state<EditorDialog>(null)
  /**
   * The template library over the editor (docs/spec/editors/design.md, Template library in
   * the editor): open, on a template's preview when `id` names one, in `lang`; `meta` its
   * catalogue entry when the opener already has it (the shell's insert mode)
   */
  templateLibrary = $state.raw<{ id?: string; lang?: string; meta?: TemplateMeta } | null>(null)
  presenting = $state(false)
  /** the show that is running records each slide's time (Rehearse Timings) */
  rehearse = $state(false)
  /** the custom show the running show plays (null: every slide) */
  customShow = $state<string | null>(null)
  /** what Present drew, for the presenter view it hands the show to (Alt+F5) */
  showInk: Record<string, ShowStroke[]> = {}
  /** the talk the show records (design-slide-tools.md, Record a talk) */
  talk = $state.raw<TalkRecorder | null>(null)
  /** the recorded talk, as a video, that the show plays in place of the deck (Play in its dialog) */
  playDoc = $state.raw<ArtboardDocument | null>(null)
  /** Insert › Screen Recording under way: how to stop it */
  recording = $state.raw<{ stop(): void } | null>(null)
  /** presenter view: notes and the next slide here, the slides in an audience window */
  presenter = $state(false)
  /** PowerPoint's Slide Sorter: every slide as a grid in place of the canvas */
  sorter = $state(false)
  /** Outline view: every slide's text in place of the canvas */
  outline = $state(false)
  /**
   * Fly-through mode (docs/spec/fly-through.md, 4.1): the fly-through editable on the canvas,
   * its ribbon in place of the speaker notes; false is Page mode
   */
  flyThrough = $state(false)
  /** Reading View: the show in the window, not full screen */
  reading = $state(false)
  /** New Comment asked the comments pane to focus its box */
  commentFocus = $state(false)
  /** View › Ruler and Gridlines on the canvas */
  ruler = $state(false)
  gridlines = $state(false)
  /** ruler guides on show (the document keeps where they are) */
  guides = $state(false)
  /** a folded page's lines, safe boxes and panel names on show (docs/spec/leaflets.md) */
  foldGuides = $state(true)
  /** moving elements snap to the page, their siblings and shown guides (View › Snapping) */
  snapping = $state(readLocalPref(SNAP_KEY) !== '0')
  /** the Find (Ctrl/⌘+F) or Find and Replace (Ctrl/⌘+H) bar */
  find = $state<'find' | 'replace' | null>(null)
  /** Format Painter: the next click (`once`) or every click (`sticky`) takes the copied style */
  painter = $state<'once' | 'sticky' | null>(null)
  /** Insert › Shapes in a presentation: the shape the next drag on the slide draws */
  drawShape = $state<string | null>(null)
  /** Draw tab: the pen or highlighter drawing on the canvas, or the eraser */
  pen = $state<Pen | 'eraser' | null>(null)
  /** the Export dialog's settings the AI asked for, taken when the dialog opens */
  exportPreset = $state.raw<ExportPreset | null>(null)
  /**
   * The format the Export dialog starts on, as a command search entry "Export as <format>"
   * asked (docs/spec/command-search.md, Save as and export types): a tile's id, taken once
   * when the dialog opens, as the person's own pick of that tile would
   */
  exportFormat = $state<string | null>(null)
  /**
   * a document of its own the Export dialog exports while it is open, in place of the open
   * one (one living picture: docs/spec/living-photo.md, 5); cleared when the dialog closes
   */
  exportDoc = $state.raw<ArtboardDocument | null>(null)
  /**
   * the deck was opened from a .pptm with a VBA project: the Export dialog's Project file and
   * PowerPoint say the macros are not saved (docs/spec/conversions.md, 11)
   */
  macros = $state(false)
  /** the deck was opened from PowerPoint and saves as one: its limits are PowerPoint's */
  pptx = $state(false)
  /**
   * the editor's tab is in front (`EditorContext.front`): behind, a playing video's playhead
   * moves on a slow timer and a voice recording's meter rests (docs/spec/shell.md,
   * Background tabs rest)
   */
  front = $state(true)
  /** the chart whose Edit data dialog is open (its toolbar button, or a double-click) */
  chartData = $state<string | null>(null)
  /** the picture the Living Photo panel edits (docs/spec/living-photo.md, 4.2) */
  living = $state<string | null>(null)
  /** bottom page strip collapsed (persisted per browser) */
  pagesCollapsed = $state(readPagesCollapsed())
  /** a video's pages bar: the scene strip is its scene list, so it starts folded */
  scenesCollapsed = $state(readScenesCollapsed())
  /** whether the pages bar is folded for a video (`video`) or the other kinds */
  pagesFolded(video: boolean): boolean {
    return video ? this.scenesCollapsed : this.pagesCollapsed
  }
  /**
   * a deck's slides folded away (its rail, or its strip on a phone): for the open deck only,
   * shown again whenever a deck opens (docs/spec/editors/presentation.md, Slides layout)
   */
  railCollapsed = $state(false)
  /** the resizable panes' sizes (each Splitter reads and keeps its own per document kind) */
  railWidth = $state(RAIL.default)
  panelWidth = $state(SIDE_PANEL.default)
  notesHeight = $state(NOTES.default)
  /** the room the window leaves each pane, px: the editor measures it (Editor.svelte) */
  railRoom = $state(Infinity)
  panelRoom = $state(Infinity)
  notesRoom = $state(Infinity)
  /** the speaker notes' measured height, px (NotesPane.svelte) */
  notesMeasured = $state(0)

  constructor() {
    provideCanvasHost({ ui: this }) // the canvas reads the show through its host
  }

  /** the sizes the panes show: the sizes chosen, within that room */
  get railShown() {
    return shownSize(RAIL, this.railWidth, this.railRoom)
  }
  get panelShown() {
    return shownSize(SIDE_PANEL, this.panelWidth, this.panelRoom)
  }
  get notesShown() {
    return shownSize(NOTES, this.notesHeight, this.notesRoom)
  }

  /**
   * Back to a fresh editor, when it closes: the shared state must not carry a mode, a
   * view or a recording into the next document. A recording under way stops, and what
   * it recorded is dropped. Only the page strip's persisted fold stays.
   */
  reset() {
    this.recording?.stop()
    this.recording = null
    void this.talk?.finish()
    this.talk = null
    this.dialog = null
    this.templateLibrary = null
    this.presenting = false
    this.playDoc = null
    this.rehearse = false
    this.customShow = null
    this.showInk = {}
    this.presenter = false
    this.sorter = false
    this.outline = false
    this.flyThrough = false
    this.reading = false
    this.commentFocus = false
    this.ruler = false
    this.gridlines = false
    this.guides = false
    this.foldGuides = true
    this.find = null
    this.painter = null
    this.drawShape = null
    this.pen = null
    this.chartData = null
    this.living = null
    this.exportPreset = null
    this.exportFormat = null
    this.exportDoc = null
    this.macros = false
    this.pptx = false
    this.front = true
  }

  /** V, Esc or leaving the Draw panel: no pen, eraser or shape armed */
  putToolsDown() {
    this.pen = null
    this.drawShape = null
  }

  toggleSnapping() {
    this.snapping = !this.snapping
    writeLocalPref(SNAP_KEY, this.snapping ? '1' : '0')
  }

  togglePages(video = false) {
    const folded = !this.pagesFolded(video)
    if (video) this.scenesCollapsed = folded
    else this.pagesCollapsed = folded
    writeLocalPref(video ? SCENES_KEY : PAGES_KEY, folded ? '1' : '0')
  }
  /**
   * The status bar's pages button and the palette's "Show or hide the page strip": a deck
   * folds its slides (rail or phone strip), anything else its remembered pages bar
   */
  toggleStrip(deck: boolean, video: boolean) {
    if (deck) this.railCollapsed = !this.railCollapsed
    else this.togglePages(video)
  }
}

export const ui = new UiState()
