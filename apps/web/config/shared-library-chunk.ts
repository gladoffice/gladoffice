// SPDX-License-Identifier: Apache-2.0
import {
  agentSurface,
  appUpdates,
  artboardShared,
  audioEffectParts,
  audioModelParts,
  codeLayer,
  commandSearch,
  codeDiff,
  commandPalette,
  cutoutClient,
  dialogShared,
  editorHelpers,
  docsPrintParts,
  fileLock,
  formatVersion,
  gitFolder,
  docsTextParts,
  hiddenData,
  latexParser,
  lexiconExpand,
  lightfieldEdit,
  photoFilm,
  middleClick,
  musicLate,
  musicNoteValues,
  opCheck,
  pdfIdle,
  pdfText,
  ocrRuntime,
  playbackReport,
  platformBasics,
  renderToolEntry,
  editorControlChunk,
  shapeGeometry,
  sharedHelpers,
  shellEditorShared,
  shortcutTables,
  soundTags,
  mp4Helpers,
  oggOpus,
  audioFlac,
  menuHelpers,
  menuSelect,
  synthPrng,
  unitFields,
  unknownFile,
  uiShapes,
  upscaleCommands,
  upscaleParts,
  imageAdjust,
  imageAnimation,
  imageDialogs,
  imageDocument,
  imagePaint,
  imageFilters,
  docsRibbonLocale,
  imageLateLocale,
  imageOnUse,
  imageOutside,
  imageSize,
  imageText,
  imageUseChunks,
  versionHistory,
} from './shared-helpers'
import { scene3dChunk } from './scene3d-chunks'

/** The chunk of a library Rollup would otherwise cut into many tiny shared chunks. */
export function sharedLibraryChunk(id: string): string | undefined {
  const path = id.replaceAll('\\', '/')
  // Svelte's client runtime and what it imports (not the mode flags, internal/flags/ but
  // its index, which switch a mode on when imported, so they stay with their importers),
  // with the shell's language helpers, Vite's preload helper and the shared scroll and
  // yield helpers: the shell and every first open load them all
  if (
    svelteRuntime.test(path) ||
    shellLanguage.test(path) ||
    sharedHelpers.test(path) ||
    path === preloadHelper
  )
    return 'svelte'
  // what Docs and Code & Text load for work off the main thread: the Markdown converters
  // they and the e-book viewer load on use share the diagram languages with it; a large
  // file's SHA-256 in a worker (`content-digest-off-page` and its job), on use, rides along
  if (offThread.test(path)) return 'off-thread'
  // React's core, which only the editors written in React load: on its own, it stays out
  // of the shared chunks Docs opens with (quality.md, Budgets)
  if (reactCore.test(path)) return 'react'
  // the renamed-kinds table, and apart from it the shared MenuSelect (config/shared-helpers.ts)
  if (shellEditorShared.test(path)) return 'renamed-kinds'
  if (menuSelect.test(path)) return 'menu-select'
  if (menuHelpers.test(path)) return 'menu-helpers'
  // the unit box, the number field with a unit and the unit parser (config/shared-helpers.ts)
  if (unitFields.test(path)) return 'unit-field'
  // the op checks with the alias normalizer, and the agent surface's parts (config/shared-helpers.ts)
  if (opCheck.test(path)) return 'op-check'
  if (agentSurface.test(path)) return 'agent-surface'
  // the render tool's catalog entry with the export settings (config/shared-helpers.ts)
  if (renderToolEntry.test(path)) return 'export-settings'
  // the formats' version rule with the newer-file error (config/shared-helpers.ts)
  if (formatVersion.test(path)) return 'format-version'
  // the rule for middle, Ctrl and ⌘ clicks, loaded after the first paint (config/shared-helpers.ts)
  if (middleClick.test(path)) return 'middle-click'
  // The shell warms both after paint, before the first question or shortcut.
  if (commandPalette.test(path)) return 'command-palette'
  // the search lexicon's expander with the template files' one (config/shared-helpers.ts)
  if (lexiconExpand.test(path)) return 'expand'
  // command search, one chunk on first use (config/shared-helpers.ts)
  if (commandSearch.test(path)) return 'command-search'
  // version history, one chunk on first save or first open (config/shared-helpers.ts)
  if (versionHistory.test(path)) return 'version-history'
  // the desktop app's git folders, one chunk where they exist (config/shared-helpers.ts)
  if (gitFolder.test(path)) return 'git-folder'
  // the same-file lock with its strip, one chunk after a file opens (config/shared-helpers.ts)
  if (fileLock.test(path)) return 'file-lock'
  // what an opened file's bytes decide, one chunk on first use (config/shared-helpers.ts)
  if (unknownFile.test(path)) return 'unknown-file'
  // the light field's popover, presets and insert: one chunk on first use (config/shared-helpers.ts)
  if (lightfieldEdit.test(path)) return 'lightfield-edit'
  // Photos to pages: reading photos and music, one chunk on first use (config/shared-helpers.ts)
  if (photoFilm.test(path)) return 'photo-film'
  // the code layer's runner, trust record and helpers as one chunk (config/shared-helpers.ts)
  if (codeLayer.test(path)) return 'code-layer'
  // Music's Transpose dialog with the stretchRhythm engine, on first use (config/shared-helpers.ts)
  if (musicNoteValues.test(path)) return 'music-note-values'
  // Music's Marks and Master tabs and problems list, right after the first open
  if (musicLate.test(path)) return 'music-late'
  // PDF's idle part: the page-side clients of its two workers (config/shared-helpers.ts)
  if (pdfIdle.test(path)) return 'pdf-idle'
  // pdf-text with the page pictures Docs' and Sheets' PDF exports share (config/shared-helpers.ts)
  if (pdfText.test(path)) return 'pdf-text'
  // tesseract.js's page side with the runtime fontkit needs too (config/shared-helpers.ts)
  if (ocrRuntime.test(path)) return 'tesseract'
  // the LaTeX parser, loaded after Docs opens and by the equation dialogs (config/shared-helpers.ts)
  if (latexParser.test(path)) return 'latex-parser'
  // Inspect document, one chunk on first use (config/shared-helpers.ts)
  if (hiddenData.test(path)) return 'hidden-data'
  // the desktop app's update dialogs, one chunk on first use (config/shared-helpers.ts)
  if (appUpdates.test(path)) return 'app-updates'
  // Smart Upscale & Enhance, one chunk on first use, and the models worker's page side (config/shared-helpers.ts)
  if (upscaleParts.test(path)) return 'upscale'
  if (upscaleCommands.test(path)) return 'upscale-command'
  if (cutoutClient.test(path)) return 'cutout-client'
  // the image editor's long actions and the small on-use parts with them (config/shared-helpers.ts)
  if (imageOnUse.test(path)) return 'long-actions'
  if (imageOutside.test(path)) return 'image-outside'
  if (imagePaint.test(path)) return 'image-paint'
  // its document, its texts, and its sizes and turns: a chunk each (config/shared-helpers.ts)
  if (imageDocument.test(path)) return 'image-document'
  if (imageText.test(path)) return 'image-text'
  if (imageSize.test(path)) return 'image-size'
  // its pixel filters, one chunk on the first filter chosen (config/shared-helpers.ts)
  if (imageFilters.test(path)) return 'image-filters'
  // its adjustments' dialogs, the files of animations, and its other dialogs: a chunk each (config/shared-helpers.ts)
  if (imageAdjust.test(path)) return 'image-adjust'
  if (imageAnimation.test(path)) return 'image-animation'
  if (imageDialogs.test(path)) return 'image-dialogs'
  // its bars, tools and panels, in four chunks by what is used together (config/shared-helpers.ts)
  for (const [name, modules] of imageUseChunks) if (modules.test(path)) return name
  // one chunk per language of the image editor's late strings (config/shared-helpers.ts)
  const lateLocale = imageLateLocale.exec(path)?.[1]
  if (lateLocale) return `image-late-${lateLocale}`
  // one chunk per language of Docs' ribbon, editor and table words (config/shared-helpers.ts)
  const docsLocale = docsRibbonLocale.exec(path)?.[1]
  if (docsLocale) return `docs-ribbon-${docsLocale}`
  // Audio's effect dialog with the effect runner, on the first effect opened (config/shared-helpers.ts)
  if (audioEffectParts.test(path)) return 'effect-run'
  // Code & Text's and Audio's Keyboard shortcuts lists, on first use (config/shared-helpers.ts)
  if (shortcutTables.test(path)) return 'shortcut-table'
  // Code & Text's diff view with the merge view and the agent's diff (config/shared-helpers.ts)
  if (codeDiff.test(path)) return 'code-diff'
  // Audio's model, peaks, resampler and range effects: one request in its opening (config/shared-helpers.ts)
  if (audioModelParts.test(path)) return 'peaks'
  // a sound file's tag reader with the one Info writer, one request (config/shared-helpers.ts)
  if (soundTags.test(path)) return 'sound-tags'
  // the MP4 writers' AAC choice and export-time cleaner, one request on export (config/shared-helpers.ts)
  if (mp4Helpers.test(path)) return 'aac-choice'
  // Save As Ogg Opus's mix-down and encoder, apart from the MP3 encoder's chunk (config/shared-helpers.ts)
  if (oggOpus.test(path)) return 'ogg-opus'
  // the FLAC writer Audio preloads, never in the MP3 encoder's chunk (config/shared-helpers.ts)
  if (audioFlac.test(path)) return 'flac'
  // the synthesizer's PRNG with its reverb: no request of its own in Music's opening (config/shared-helpers.ts)
  if (synthPrng.test(path)) return 'reverb'
  // Docs' PDF export with pdf-lib, and its text parts without (config/shared-helpers.ts)
  if (docsPrintParts.test(path)) return 'docs-print'
  if (docsTextParts.test(path)) return 'docs-text'
  // the shape gallery and its clip paths: one request on use for Sheets and Docs (config/shared-helpers.ts)
  if (uiShapes.test(path)) return 'shapes'
  // the preset geometry with the shape path builders, which Docs' first open draws with
  if (shapeGeometry.test(path)) return 'preset-geometry'
  // the modal contract with its Tab wrap and the in-view attachments (config/shared-helpers.ts)
  if (dialogShared.test(path)) return 'dialog-tab'
  // the File menu, the quick-access group beside it with its icons (Search commands' own and
  // its key test, command-search/button.ts, which the editors' shortcut lists read too) and the icon component
  // they draw with, the Keyboard shortcuts button of the bottom bars (editors.md, Keyboard
  // shortcuts button): every editor's opening loads them all, so one request instead of several;
  // with the small helpers the editors share (config/shared-helpers.ts, editorHelpers) and the
  // SVG family's menu bar and library button with their stylesheet as text, which only a
  // family piece puts into its document (about 3 KB Brotli; Image, Audio, Music, Code & Text,
  // SVG and the viewers draw them; the Office and Artboard editors load no CSS of theirs;
  // docs/spec/shell.md, Editor families › Loading)
  if (fileMenuParts.test(path) || editorHelpers.test(path)) return 'FileMenu'
  // the playback report of the editors that play (config/shared-helpers.ts)
  if (playbackReport.test(path)) return 'playback'
  // the platform's errors and text decoding, out of its entry chunk (config/shared-helpers.ts)
  if (platformBasics.test(path)) return 'platform-text'
  // the artboard's export fonts and the list markers they read: Design's and Slides' first
  // open loads them, and the SVG editor's SVG export too, from outside the artboard; one
  // chunk instead of two split off the artboard's; with the editor's capability registry
  // (config/shared-helpers.ts, artboardShared)
  if (exportFonts.test(path) || artboardShared.test(path)) return 'export-fonts'
  // three.js (config/scene3d-chunks.ts)
  return editorControlChunk(path) ?? scene3dChunk(path)
}
const svelteRuntime =
  /\/node_modules\/(?:svelte\/src\/(?:internal\/(?:client|shared)\/|internal\/flags\/index\.js|attachments\/|store\/|legacy\/legacy-client\.js|reactivity\/(?:create-subscriber|media-query|reactive-value)\.js|(?:constants|utils|escaping|index-client)\.js)|esm-env\/|clsx\/)/
const preloadHelper = '\0vite/preload-helper.js'
const reactCore =
  /\/node_modules\/react\/(?:index|jsx-runtime|cjs\/react(?:-jsx-runtime)?\.production)\.js/
const shellLanguage = /\/packages\/i18n\/src\/(?:index|key-names)\.ts$/
const offThread =
  /\/packages\/markdown-docx\/src\/(?:off-thread|markup-jobs|diagrams-core)\.ts$|\/packages\/platform\/src\/(?:timed-worker|shared-strings|content-digest-off-page|content-digest-job)\.ts$|\/node_modules\/w3c-keyname\//
const exportFonts = /\/packages\/artboard\/src\/(?:fonts\/embed|text\/list)\.ts$/
const fileMenuParts =
  /\/packages\/ui\/src\/(?:FileMenu\.svelte|QuickAccess\.svelte|command-search\/button\.ts|svelte\/(?:Icon|MenuBar|LibraryButton|ShortcutsButton)\.svelte|strings-file-menu\.ts|file-menu-locales\/en\.ts|file-menu\.css|menu-bar-styles\.ts|menu-bar\.css\?inline)(?:\?|$)|\/node_modules\/lucide\/dist\/esm\/icons\/(?:save|undo-2|redo-2)\.mjs\?lucide-for=ui$/
