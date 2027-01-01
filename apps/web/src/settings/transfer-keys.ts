// SPDX-License-Identifier: Apache-2.0
/**
 * What Export settings carries and what it never does (docs/spec/shell.md, Settings › Back
 * up): every key the app stores is in one of these lists, which the export, the import and
 * the tests share. A key is a name, or a pattern for the keys made per kind or document.
 */
type Key = string | RegExp

/** the categories, in the dialog's order */
export const CATEGORIES = [
  'settings',
  'home',
  'appearance',
  'ocr',
  'editors',
  'ai',
  'offline',
  'updates',
] as const
export type Category = (typeof CATEGORIES)[number]

/** localStorage keys (the browser's, per origin) by category */
export const LOCAL_KEYS: Record<Exclude<Category, 'ai' | 'updates'>, readonly Key[]> = {
  settings: [
    'gladoffice.shell.middleClick',
    'gladoffice.convert.recipes',
    'gladoffice.home.heading',
    'gladoffice.home.descriptions',
    'gladoffice.ui.userName',
    'gladoffice.ui.region',
    'gladoffice.docs.defaultPaper',
    'gladoffice.ui.motion',
    'gladoffice.gitFolder.askNote',
    'gladoffice.content.table',
    // the Tools page: the units used last, the chosen zones, country and state, the timer's sound
    'gladoffice.tools.units',
    'gladoffice.tools.holidays',
    'gladoffice.tools.zones',
    'gladoffice.tools.timerOptions',
  ],
  home: ['gladoffice.home.layout'],
  appearance: ['gladoffice.ui.theme', 'gladoffice.ui.language'],
  ocr: ['gladoffice.ui.ocrLanguage'],
  editors: [
    // Docs
    'gladoffice.docs.measurementUnit',
    'gladoffice.docs.spellcheck',
    'gladoffice.docs.autocorrect',
    'gladoffice.docs.dictationLanguage',
    'gladoffice.docs.pasteFromOtherApps',
    'gladoffice.docs.darkPage',
    'gladoffice.docs.showNav',
    'gladoffice.docs.navPrefs',
    'gladoffice.docs.navWidth',
    'gladoffice.docs.tableGridlines',
    'gladoffice.docs.ribbonCollapsed',
    'gladoffice.docs.marginLastCustom',
    // Sheets
    'gladoffice.sheets.ribbonCollapsed',
    'gladoffice.sheets.crossHighlight',
    'gladoffice.sheets.statusBarStats',
    'gladoffice.sheets.delimitedSaveNoWarning',
    // PDF
    'gladoffice.pdf.viewPreferences',
    'gladoffice.pdf.cjkRegion',
    'gladoffice.pdf.spellcheck',
    // Design, Slides and Video (the artboard editor): templates' preview, panes, timeline
    'gladoffice.artboard.templatePreview',
    'gladoffice.styles.favourites',
    'gladoffice.artboard.railCollapsed',
    'gladoffice.artboard.pagesCollapsed',
    'gladoffice.artboard.snapping',
    /^gladoffice\.artboard\.(?:railWidth|panelWidth|notesHeight):[a-z0-9-]+$/,
    'gladoffice.video.scenesCollapsed',
    'gladoffice.video.timelineCollapsed',
    'gladoffice.video.timelineZoom',
    'gladoffice.video.timelineBeats',
    'gladoffice.video.timelineSnap',
    // Image: My brushes, My looks, Mouse and finger: pressure from speed
    'gladoffice.image.brushes',
    'gladoffice.image.looks',
    'gladoffice.image.pressureFromSpeed',
    // SVG, Music, Ebook
    'gladoffice.svg.exportText',
    'gladoffice.svg.optimizeOptions',
    'gladoffice.music.metronome',
    'gladoffice.music.countIn',
    'gladoffice.music.playOnEntry',
    'gladoffice.music.recordGrid',
    'gladoffice.music.piano',
    /^gladoffice\.music\.(?:accompaniment|tempoMark):.+$/,
    'gladoffice.ebook.readerState',
    // Generate a picture: the model id chosen for each provider
    /^gladoffice\.ai\.pictureModel:[a-z]+$/,
    // Translate document: the terms
    'gladoffice.translate.terms',
  ],
  offline: ['gladoffice.shell.offlineMode', /^gladoffice\.shell\.openWith:[a-z0-9]+$/],
}

/** the platform's settings store (IndexedDB `settings`) by category */
export const STORED_KEYS: Partial<Record<Category, readonly string[]>> = {
  home: ['shell.recentSort'],
  editors: ['theme', 'documentTheme'],
  ai: ['gladoffice.ai.instructions.v1', 'gladoffice.ai.review.v1', 'aiPanelPrefs'],
}

/**
 * Never exported, and never imported even from a file that holds them: keys, grants and
 * private records, lists of recent use, caches and the state of one tab or session.
 */
export const EXCLUDED_KEYS: readonly Key[] = [
  // AI provider keys and endpoints, in the browser and the desktop keychain
  'gladoffice.ai.configuration',
  'ai-configuration',
  // the GitHub token of Publish (publish-site.md, 7)
  'gladoffice.publish.githubToken',
  // the websites opened on this device, by their repositories (site-content.md, 1)
  'gladoffice.content.sites',
  // the AI settings revision older builds kept: this browser's own
  'gladoffice.ai.revision',
  // grants the app was given
  'gladoffice.ai.connectHosts',
  // which AI this browser uses follows the key and the connector it holds (ai.md, One AI at a time)
  'gladoffice.ai.inUse',
  // trust given on this device only: scripts of code elements (code-layer.md 4)
  'gladoffice.code.trusted',
  // private records: signatures, trusted certificates, reading positions
  'gladoffice.pdf.signatures',
  'gladoffice.pdf.trustedCertificates',
  'gladoffice.pdf.readingPosition',
  // lists of recent use and history
  'gladoffice.artboard.motionRecent',
  'gladoffice.artboard.styleRecent',
  'gladoffice.ui.commandSearchRecent',
  /^gladoffice\.docs\.listRecent:/,
  'gladoffice.sheets.findHistory',
  'gladoffice.sheets.replaceHistory',
  'shell.starred',
  // this browser's running timers (tools.md)
  'gladoffice.tools.countdowns',
  'gladoffice.tools.stopwatch',
  // caches, the session and one tab's state
  'gladoffice.shell.editorUse',
  'gladoffice-stale-build-reload',
  'gladoffice-math-clipboard',
  'gladoffice-elements',
  'gladoffice-slides',
  'gladoffice-svg-layers',
  'gladoffice-scene3d-timeline-height',
  'shell.session',
  'shell.thumbnails',
  // dismissed font notices, by this device's file ids (docs/spec/fonts.md, Font substitution notice)
  'shell.fontNotices',
  // this machine's regional format, read at each start (shell.md, Settings › Region)
  'gladoffice.desktop.systemRegion',
  // this machine's switch off native compute, for measurement (native-compute.md, Opt-out)
  'gladoffice.native.off',
  // whether this browser was already asked for persistent storage (mobile.md)
  'gladoffice-persist-asked',
  'gladoffice.pdf.charcodeStrategy',
  'gladoffice.docs.aiRewriteAcknowledged',
  // exported web pages' own, and the style and Help sites', not the app's
  'gladoffice.export.colorScheme',
  'gladoffice.export.motionPaused',
  'gladoffice.styles.occasion',
  'gladoffice.styles.promptOptions',
  'gladoffice-styles-open',
  'gladoffice.help.intro',
  // the artboard's own documents in the settings store: user content, not preferences
  'artboard.my-templates',
  'artboard.uploads',
]

const matches = (key: string, pattern: Key) =>
  typeof pattern === 'string' ? pattern === key : pattern.test(key)

/** the category a localStorage key is exported under, if any */
export function localCategory(key: string): Category | undefined {
  if (EXCLUDED_KEYS.some((pattern) => matches(key, pattern))) return undefined
  for (const [category, keys] of Object.entries(LOCAL_KEYS))
    if (keys.some((pattern) => matches(key, pattern))) return category as Category
  return undefined
}

/** the category a settings-store key is exported under, if any */
export function storedCategory(key: string): Category | undefined {
  if (EXCLUDED_KEYS.some((pattern) => matches(key, pattern))) return undefined
  for (const [category, keys] of Object.entries(STORED_KEYS))
    if (keys.includes(key)) return category as Category
  return undefined
}

/** whether a key is in either list: exported or explicitly never exported */
export const classified = (key: string): boolean =>
  !!localCategory(key) ||
  !!storedCategory(key) ||
  EXCLUDED_KEYS.some((pattern) => matches(key, pattern))
