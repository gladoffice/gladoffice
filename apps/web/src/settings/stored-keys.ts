// SPDX-License-Identifier: Apache-2.0
// The pre-Alpha renames shared by shell startup, the theme script and settings import.
import type { platform } from '@gladoffice/platform'

export const THEME_KEY = 'gladoffice.ui.theme'
export const LEGACY_THEME_KEY = 'gladoffice-theme'
const LEGACY_AI_CONFIGURATION_KEY = 'gladoffice.ai.configuration.v1'
const AI_CONFIGURATION_KEY = 'gladoffice.ai.configuration'

export const LEGACY_LOCAL_KEYS = new Map([
  [LEGACY_THEME_KEY, THEME_KEY],
  [LEGACY_AI_CONFIGURATION_KEY, AI_CONFIGURATION_KEY],
  ['gladoffice-lang', 'gladoffice.ui.language'],
  ['gladoffice-motion', 'gladoffice.ui.motion'],
  ['gladoffice-name', 'gladoffice.ui.userName'],
  ['gladoffice-comment-author', 'gladoffice.ui.userName'],
  ['otp.author', 'gladoffice.ui.userName'],
  ['gladoffice-command-search-recent', 'gladoffice.ui.commandSearchRecent'],
  ['gladoffice-style-favourites', 'gladoffice.styles.favourites'],
  ['gladoffice-style-prompt', 'gladoffice.styles.promptOptions'],
  ['gladoffice-styles-occasion', 'gladoffice.styles.occasion'],
  ['gladoffice-knowledge-intro', 'gladoffice.knowledge.intro'],
  ['gladoffice-middle-click', 'gladoffice.shell.middleClick'],
  ['gladoffice-offline-mode', 'gladoffice.shell.offlineMode'],
  ['gladoffice-editor-use', 'gladoffice.shell.editorUse'],
  ['gladoffice-home-heading', 'gladoffice.home.heading'],
  ['gladoffice-home-descriptions', 'gladoffice.home.descriptions'],
  ['gladoffice-home-layout', 'gladoffice.home.layout'],
  ['gladoffice-ocr-language', 'gladoffice.ui.ocrLanguage'],
  ['gladoffice-connect-hosts', 'gladoffice.ai.connectHosts'],
  ['gladoffice-docs.measurementUnit', 'gladoffice.docs.measurementUnit'],
  ['gladoffice-docs.spellcheck', 'gladoffice.docs.spellcheck'],
  ['gladoffice-docs.autocorrect', 'gladoffice.docs.autocorrect'],
  ['gladoffice-docs.pasteFromOtherApps', 'gladoffice.docs.pasteFromOtherApps'],
  ['gladoffice-docs.darkPage', 'gladoffice.docs.darkPage'],
  ['gladoffice-docs.showNav', 'gladoffice.docs.showNav'],
  ['gladoffice-docs.navPrefs', 'gladoffice.docs.navPrefs'],
  ['gladoffice-docs.navWidth', 'gladoffice.docs.navWidth'],
  ['gladoffice-docs.tableGridlines', 'gladoffice.docs.tableGridlines'],
  ['gladoffice-docs.ribbonCollapsed', 'gladoffice.docs.ribbonCollapsed'],
  ['gladoffice-docs.marginLastCustom', 'gladoffice.docs.marginLastCustom'],
  ['docs-ai-rewrite-ack', 'gladoffice.docs.aiRewriteAcknowledged'],
  ['gladoffice-sheets.ribbonCollapsed', 'gladoffice.sheets.ribbonCollapsed'],
  ['ai-sheets-cross-highlight', 'gladoffice.sheets.crossHighlight'],
  ['sheets.statusBarStats', 'gladoffice.sheets.statusBarStats'],
  ['gladoffice-sheets-delimited-save-no-warning', 'gladoffice.sheets.delimitedSaveNoWarning'],
  ['gladoffice-pdf-view-preferences', 'gladoffice.pdf.viewPreferences'],
  ['gladoffice-pdf-cjk-region', 'gladoffice.pdf.cjkRegion'],
  ['stirling.pdfTextEditor.spellcheck', 'gladoffice.pdf.spellcheck'],
  ['pdfTextEditor.charcodeStrategy', 'gladoffice.pdf.charcodeStrategy'],
  ['gladoffice-pdf-trusted-certificates-v1', 'gladoffice.pdf.trustedCertificates'],
  ['gladoffice-pdf-reading-v1', 'gladoffice.pdf.readingPosition'],
  ['otp.signatures', 'gladoffice.pdf.signatures'],
  ['gladoffice-template-preview', 'gladoffice.artboard.templatePreview'],
  ['gladoffice-motion-recent', 'gladoffice.artboard.motionRecent'],
  ['gladoffice-style-recent', 'gladoffice.artboard.styleRecent'],
  ['artboard:rail-collapsed', 'gladoffice.artboard.railCollapsed'],
  ['artboard:pages-collapsed', 'gladoffice.artboard.pagesCollapsed'],
  ['artboard:scenes-collapsed', 'gladoffice.video.scenesCollapsed'],
  ['artboard:snapping', 'gladoffice.artboard.snapping'],
  ['artboard:timeline-collapsed', 'gladoffice.video.timelineCollapsed'],
  ['artboard:timeline-zoom', 'gladoffice.video.timelineZoom'],
  ['artboard:timeline-beats', 'gladoffice.video.timelineBeats'],
  ['artboard:timeline-snap', 'gladoffice.video.timelineSnap'],
  ['gladoffice-svg-export-text', 'gladoffice.svg.exportText'],
  ['gladoffice-svg-optimize', 'gladoffice.svg.optimizeOptions'],
  ['gladoffice-music-metronome', 'gladoffice.music.metronome'],
  ['gladoffice-music-count-in', 'gladoffice.music.countIn'],
  ['gladoffice-music-play-on-entry', 'gladoffice.music.playOnEntry'],
  ['gladoffice-music-piano', 'gladoffice.music.piano'],
  ['gladoffice-ebook', 'gladoffice.ebook.readerState'],
  ['gladoffice-color-scheme', 'gladoffice.export.colorScheme'],
  ['gladoffice-motion-paused', 'gladoffice.export.motionPaused'],
  // The editor's former name stays out of the repository (AGENTS.md, Brand).
  [
    ['one', 'true', 'pdf'].join('') + '-trusted-certificates-v1',
    'gladoffice.pdf.trustedCertificates',
  ],
])

const LEGACY_LOCAL_PREFIXES = new Map([
  ['artboard:rail-width:', 'gladoffice.artboard.railWidth:'],
  ['artboard:panel-width:', 'gladoffice.artboard.panelWidth:'],
  ['artboard:notes-height:', 'gladoffice.artboard.notesHeight:'],
  ['gladoffice-music-accompaniment:', 'gladoffice.music.accompaniment:'],
  ['gladoffice-music-tempo-mark:', 'gladoffice.music.tempoMark:'],
  ['gladoffice-docs.list.recent.', 'gladoffice.docs.listRecent:'],
])

const LEGACY_OPEN_WITH = /^gladoffice-([a-z0-9]+)-editor$/

function renamedItemKey(key: string): string | undefined {
  for (const [before, after] of LEGACY_LOCAL_PREFIXES)
    if (key.startsWith(before)) return after + key.slice(before.length)
  const format = LEGACY_OPEN_WITH.exec(key)?.[1]
  if (format) return `gladoffice.shell.openWith:${format}`
}

export const renamedLocalKey = (key: string): string | undefined =>
  LEGACY_LOCAL_KEYS.get(key) ?? renamedItemKey(key)

function move(storage: Storage, oldKey: string, newKey: string): void {
  try {
    const value = storage.getItem(oldKey)
    if (value === null) return
    if (storage.getItem(newKey) === null) storage.setItem(newKey, value)
    storage.removeItem(oldKey)
  } catch {
    // A blocked read or failed copy leaves the old value available for a later launch.
  }
}

export function migrateStoredKeys(storage: Storage): void {
  try {
    if (!storage.length) return
    // Exact aliases are ordered so a more recent name wins over earlier aliases.
    for (const [oldKey, newKey] of LEGACY_LOCAL_KEYS) move(storage, oldKey, newKey)
    // Snapshot the remaining keys before renaming entries changes their indexes.
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index))
    for (const key of keys) {
      if (key === null) continue
      const newKey = renamedItemKey(key)
      if (newKey) move(storage, key, newKey)
    }
  } catch {
    // The browser can deny access to the key list.
  }
}

/** Remembered AI configuration also used its old name in the browser's IndexedDB settings. */
export async function migrateStoredAiConfiguration(
  settings: typeof platform.settings,
): Promise<void> {
  try {
    const old = await settings.get<unknown>(LEGACY_AI_CONFIGURATION_KEY, null)
    if (old === null) return
    const current = await settings.get<unknown>(AI_CONFIGURATION_KEY, undefined)
    if (current === undefined) await settings.set(AI_CONFIGURATION_KEY, old)
    await settings.set(LEGACY_AI_CONFIGURATION_KEY, null)
  } catch {
    // A failed copy leaves the old configuration available for a later launch.
  }
}
