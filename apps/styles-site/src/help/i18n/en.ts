// SPDX-License-Identifier: Apache-2.0
// The Help site's own words (docs/spec/help-site.md, Content files, Languages): the
// templates' headings, buttons and labels, the GladOffice line. English
// is the source; text fields use the content's three inline marks.
// `{app}`, `{format}`, `{from}`, `{to}` and `{count}` are placeholders.

export default {
  // the section in the top bar and the breadcrumbs (renamed from Knowledge, owner 2026-12-01)
  sectionName: 'GladOffice Help',
  crumbHome: 'GladOffice',
  crumbHelp: 'Help',
  crumbApps: 'Apps',
  crumbFormats: 'Formats',
  crumbConvert: 'Conversions',
  breadcrumb: 'Breadcrumb',
  skipToContent: 'Skip to content',

  // buttons ("Open <App name>", owner 2026-11-12, design/STATE.md)
  openApp: 'Open {app}',
  openFormat: 'Open {format} files',

  // the GladOffice intro under every hero (owner, 2026-11-13): a lead and four cards with the
  // suite's promises (README.md "No account, application server, advertising or analytics";
  // docs/spec/shell.md install table; AGENTS.md "No third-party requests at runtime";
  // docs/spec/ai.md)
  aboutGladOffice: 'About GladOffice',
  introLead: '{brand} is a free and open-source office suite that runs in your browser.',
  introDevice: 'Nothing leaves your device',
  introDeviceText:
    'Frontend-only, just static files: the whole app runs on your device, so no server ever sees your documents. Everything is local and not uploaded.',
  introAccount: 'No account, no tracking',
  introAccountText: "Open it and start. There's no sign-up, and nothing counts what you do.",
  introOffline: 'Works offline',
  // the link is the app's Install page (shell.md; owner, 2026-11-16)
  introOfflineText:
    '[Install it](/#/install) from your browser or as a desktop app, then use it without a connection.',
  // a key in the app, or the user's own harness over MCP or the CLI (docs/spec/ai.md,
  // docs/spec/agent-connector.md; owner, 2026-11-16)
  introAi: 'AI only when you connect it',
  introAiText:
    "AI stays off until you connect it: add your own provider's key, or let an agent on your own AI subscription, such as Claude Code or Codex, work in GladOffice through MCP or the command line. GladOffice has no AI server.",
  // the chevron button that folds the intro to its lead line and opens it again
  introToggle: 'Show or hide the details',

  // headings of the templates
  atAGlance: 'At a glance',
  facts: 'Facts',
  glanceOpens: 'Opens',
  // the rest of a long Opens, Saves or Exports row, behind a disclosure
  moreFormats: '+{count} more',
  glanceSaves: 'Saves',
  glanceExports: 'Exports',
  glanceFrom: 'From',
  glanceTo: 'To',
  glanceApp: 'App',
  glanceUploads: 'Uploads',
  glanceUploadsNone: 'None',
  features: 'What you can do',
  conversions: 'Conversions',
  conversionsFrom: '{format} to other formats',
  conversionsTo: 'Other formats to {format}',
  comingTag: 'coming',
  appsThatOpen: 'GladOffice apps that open {format}',
  appColumn: 'App',
  appDoesColumn: 'What it does with {format}',
  compared: '{format} compared',
  howTo: 'How to convert {from} to {to}',
  keptAndChanges: 'What is kept and what changes',
  kept: 'Kept',
  changes: 'Changes',
  questions: 'Questions',
  relatedApps: 'Related apps',
  relatedFormats: 'Related formats',
  relatedConversions: 'Related conversions',
  seeAlso: 'The formats and the app',
  formatPage: 'What is {format}?',
  formatPageLine: 'The {format} format, explained',
  appPageLine: 'The {app} app',
  conversionLine: '{from} to {to}',

  // the end call of each page type; the suite's promises are the intro's alone (No repeats)
  endApp: 'Ready when you are',
  endAppText: 'Open a file or start a new one.',
  endFormat: 'Open {format} files',
  endFormatText: 'Open a file to see what is inside.',
  endConvert: 'Convert your file',
  endConvertText: 'Open your file, then save it in the new format.',

  // index pages and the hub
  editors: 'Editors',
  viewers: 'Viewers',
  wayApps: 'Apps',
  wayAppsText: '{count} apps: what each one does and which files it opens',
  wayFormats: 'File formats',
  wayFormatsText: '{count} formats: what each one is and how to open it',
  wayConvert: 'Conversions',
  wayConvertText: '{count} conversions, each with steps and what is kept',
  allApps: 'All apps',
  allFormats: 'All formats',
  allConversions: 'All conversions',
  waysIn: 'Three ways in',
  common: 'Common pages',
  // the /formats filter (Page templates › Index pages); {count} of {total} formats shown
  filterFind: 'Find a format',
  filterCategory: 'Category',
  filterAll: 'All categories',
  filterCount: '{count} of {total} formats',
  filterNone: 'No format matches.',
  convertFrom: 'From {category}',
  // the conversion diagrams (Conversion diagrams); {list} is the formats' names, comma-separated
  mapHeading: 'What converts to what',
  mapHint:
    'Choose a format to see what it can become. A highlighted format opens its conversion page, or the app that converts it.',
  mapChosen: '{format} converts to {count} formats: {list}. Press Escape to clear.',
  mapCleared: 'No format chosen.',
  // a format's or an app's conversion list, folded under its map
  moreConversions: 'All {count} conversions',
  // a target without a page of its own opens the app
  mapOpenApp: '{from} to {to} in {app}',
  // a format GladOffice opens but never writes, drawn with a dashed border
  mapOpenOnly: 'A format with a dashed border opens in GladOffice but is never written.',
  // the line that leads to the app's Batch convert tool (Batch convert links)
  batchLink: 'Convert many files at once: Batch convert',
  // the jump links of a long page (/conversions by category, a format page by section)
  onThisPage: 'On this page',
  sameFile: 'The same file can also become:',
  // a GladOffice format's page links its specification on the developer docs (docs-site.md)
  technicalSpec: 'Technical specification',

  // the guides (Guide pages): the hub's fourth way in, its list and the Help menu's item
  wayGuides: 'Guides',
  wayGuidesText: '{count} guides: getting started, AI, privacy, Office files and more',
  // each app's keyboard page (Guide pages); {app} is the app's name, {keys} the desktop app's
  // keys
  crumbShortcuts: 'Keyboard shortcuts',
  shortcutsTitle: '{app} keyboard shortcuts for Windows, Linux and Mac | GladOffice',
  shortcutsDescription:
    'Every keyboard shortcut of GladOffice {app}, group by group, with the keys for Windows and Linux and for Mac, as the app lists them.',
  shortcutsH1: '{app} keyboard shortcuts',
  shortcutsLead: 'The keys {app} lists in its own Keyboard shortcuts list, by group.',
  shortcutsOpenButton:
    'In {app}, the **Keyboard shortcuts** button in the bottom bar shows this list.',
  /** Audio's button is in its toolbar (editors.md, Keyboard shortcuts button) */
  shortcutsOpenToolbar:
    'In {app}, the **Keyboard shortcuts** button in the toolbar, before Zoom out, shows this list. In a narrow window it is in the toolbar’s **More** menu.',
  shortcutsColAction: 'Action',
  shortcutsColWin: 'Windows and Linux',
  shortcutsColMac: 'Mac',
  shortcutsInApp: 'In the desktop app: {keys}',
  shortcutsNeedsAi: 'needs AI set up',
  shortcutsByApp: 'Shortcuts by app',

  // the not-found page (404.html, Build and hosting › Not found)
  notFoundTitle: 'Page not found',
  notFoundText: 'There is nothing at this address. The link may be out of date or mistyped.',
  notFoundHub: 'Go to GladOffice Help',
  notFoundApp: 'Open GladOffice',

  // format categories (the formats and conversions index pages)
  cat_document: 'Documents',
  cat_spreadsheet: 'Spreadsheets',
  cat_presentation: 'Presentations',
  cat_pdf: 'PDF',
  cat_picture: 'Images',
  cat_vector: 'Vector and design',
  cat_audio: 'Audio',
  cat_music: 'Music and scores',
  cat_video: 'Video',
  cat_ebook: 'E-books',
  cat_archive: 'Archives',
  cat_font: 'Fonts',
  cat_code: 'Code',
  cat_text: 'Text',
  cat_data: 'Data',
  cat_model: '3D models',
  cat_mail: 'Email',
  cat_calendar: 'Calendar and contacts',
  cat_other: 'Other',
}
