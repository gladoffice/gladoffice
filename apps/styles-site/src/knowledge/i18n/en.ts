// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's own words (docs/spec/knowledge-site.md, Content files, Languages): the
// templates' headings, buttons and labels, the GladOffice line. English
// is the source; text fields use the content's three inline marks.
// `{app}`, `{format}`, `{from}`, `{to}` and `{count}` are placeholders.

export default {
  // the section in the top bar and the breadcrumbs
  sectionName: 'GladOffice Knowledge',
  crumbHome: 'GladOffice',
  crumbKnowledge: 'Knowledge',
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
  introOfflineText:
    'Install it from your browser or as a desktop app, then use it without a connection.',
  introAi: 'AI only with your key',
  introAiText:
    "AI stays off until you add your own provider's key, and then it talks only to that provider.",

  // headings of the templates
  atAGlance: 'At a glance',
  facts: 'Facts',
  glanceOpens: 'Opens',
  // the rest of a long Opens or Saves row, behind a disclosure
  moreFormats: '+{count} more',
  glanceSaves: 'Saves',
  glanceOpensAndSaves: 'Opens and saves',
  glanceFrom: 'From',
  glanceTo: 'To',
  glanceApp: 'App',
  glanceUploads: 'Uploads',
  glanceUploadsNone: 'None',
  features: 'What you can do',
  conversions: 'Conversions',
  conversionsIntro:
    'Each conversion runs in your browser. Converting a file creates a new file; your original is not changed.',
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
  related: 'Related',
  relatedApps: 'Related apps',
  relatedFormats: 'Related formats',
  relatedConversions: 'Related conversions',
  seeAlso: 'The formats and the app',
  formatPage: 'What is {format}?',
  formatPageLine: 'The {format} format, explained',
  appPageLine: 'The {app} app',
  conversionLine: '{from} to {to}',

  // the end call of each page type
  endApp: 'Ready when you are',
  endAppText: 'No download needed to start. Open a file and it stays on your device.',
  endFormat: 'Open {format} files',
  endFormatText: 'It opens in your browser and stays on your device.',
  endConvert: 'Convert your file',
  endConvertText: 'It opens in your browser and the result is saved on your device.',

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
  convertFrom: 'From {category}',
  // the conversion diagrams (Conversion diagrams); {list} is the formats' names, comma-separated
  mapHeading: 'What converts to what',
  mapHint:
    'Choose a format to see what it can become. Each highlighted format opens its conversion page.',
  mapChosen: '{format} converts to {count} formats: {list}. Press Escape to clear.',
  mapCleared: 'No format chosen.',
  // a format's or an app's conversion list, folded under its map
  moreConversions: 'All {count} conversions',
  // a format's or an app's own map; a target without a page of its own opens the app
  mapHintPage:
    'Choose a format to see what it can become. A highlighted format opens its conversion page, or the app that converts it.',
  mapOpenApp: '{from} to {to} in {app}',
  // the line that leads to the app's Batch convert tool (Batch convert links)
  batchLink: 'Convert many files at once: Batch convert',
  // the jump links of a long page (/conversions by category, a format page by section)
  onThisPage: 'On this page',
  sameFile: 'The same file can also become:',

  // the not-found page (404.html, Build and hosting › Not found)
  notFoundTitle: 'Page not found',
  notFoundText: 'There is nothing at this address. The link may be out of date or mistyped.',
  notFoundHub: 'Go to GladOffice Knowledge',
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
