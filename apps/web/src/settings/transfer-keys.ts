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
    'gladoffice-middle-click',
    'gladoffice-home-heading',
    'gladoffice-home-descriptions',
    'gladoffice-name',
    'gladoffice-motion',
  ],
  home: ['gladoffice-home-layout'],
  appearance: ['gladoffice-theme', 'gladoffice-lang'],
  ocr: ['gladoffice-ocr-language'],
  editors: [
    // Docs
    'gladoffice-docs.measurementUnit',
    'gladoffice-docs.spellcheck',
    'gladoffice-docs.autocorrect',
    'gladoffice-docs.pasteFromOtherApps',
    'gladoffice-docs.darkPage',
    'gladoffice-docs.showNav',
    'gladoffice-docs.navPrefs',
    'gladoffice-docs.navWidth',
    'gladoffice-docs.tableGridlines',
    'gladoffice-docs.ribbonCollapsed',
    'gladoffice-docs.marginLastCustom',
    // Sheets
    'gladoffice-sheets.ribbonCollapsed',
    'ai-sheets-cross-highlight',
    'sheets.statusBarStats',
    'gladoffice-sheets-delimited-save-no-warning',
    // PDF
    'gladoffice-pdf-view-preferences',
    'gladoffice-pdf-cjk-region',
    'stirling.pdfTextEditor.spellcheck',
    // Design, Slides and Video (the artboard editor): templates' preview, panes, timeline
    'gladoffice-template-preview',
    'gladoffice-style-favourites',
    /^artboard:(?:rail|pages|scenes|timeline)-[a-z]+$/,
    /^artboard:(?:rail-width|panel-width|notes-height):[a-z0-9-]+$/,
    // SVG, Music, Ebook
    'gladoffice-svg-export-text',
    'gladoffice-music-metronome',
    'gladoffice-music-count-in',
    'gladoffice-music-play-on-entry',
    'gladoffice-music-piano',
    /^gladoffice-music-(?:accompaniment|tempo-mark):[\w-]+$/,
    'gladoffice-ebook',
  ],
  offline: ['gladoffice-offline-mode', /^gladoffice-[a-z0-9]+-editor$/],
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
  'gladoffice.ai.configuration.v1',
  'ai-configuration',
  // grants the app was given
  'gladoffice-connect-hosts',
  'gladoffice-bridge-allowed',
  // private records: signatures, trusted certificates, reading positions
  'otp.signatures',
  'gladoffice-pdf-trusted-certificates-v1',
  'gladoffice-pdf-reading-v1',
  // the names each editor kept before Settings › Comments (read once, never written)
  'gladoffice-comment-author',
  'otp.author',
  // lists of recent use and history
  'gladoffice-motion-recent',
  'gladoffice-style-recent',
  'gladoffice-command-search-recent',
  /^gladoffice-docs\.list\.recent\./,
  'gladoffice.sheets.findHistory',
  'gladoffice.sheets.replaceHistory',
  'shell.starred',
  // caches, the session and one tab's state
  'gladoffice-editor-use',
  'gladoffice-stale-build-reload',
  'gladoffice-math-clipboard',
  'gladoffice-scene3d-timeline-height',
  'shell.session',
  'shell.thumbnails',
  // dismissed font notices, by this device's file ids (docs/spec/fonts.md, Font substitution notice)
  'shell.fontNotices',
  // whether this browser was already asked for persistent storage (mobile.md)
  'gladoffice-persist-asked',
  'pdfTextEditor.charcodeStrategy',
  'docs-ai-rewrite-ack',
  // exported web pages' own, and the style and Knowledge sites', not the app's
  'gladoffice-color-scheme',
  'gladoffice-motion-paused',
  /^gladoffice-styles-/,
  'gladoffice-knowledge-intro',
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
