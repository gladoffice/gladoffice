// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's own words (docs/spec/knowledge-site.md, Content files, Languages): the
// templates' headings, buttons and labels, the GladOffice line and the four promises. English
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

  // the GladOffice line (owner, 2026-11-12) and the four promises of an app page
  // (README.md "No account, application server, advertising or analytics";
  // docs/spec/shell.md install table; AGENTS.md "No third-party requests at runtime")
  aboutGladOffice: 'About GladOffice',
  gladLine:
    '**GladOffice** is a free office suite that runs in your browser. No account, no tracking, and AI only if you add your own key.',
  promiseOffline: 'Works offline',
  promiseOfflineText: 'Install it once and keep working without a connection.',
  promiseDevice: 'Your files stay on your device',
  promiseDeviceText: 'Nothing is uploaded. The work happens in your browser.',
  promiseAccount: 'No account',
  promiseAccountText: 'No sign-up, no email, no trial. Open the page and start.',
  promiseFree: 'Free and open source',
  promiseFreeText: 'No ads, no watermarks, no paid tier. The code is public.',

  // headings of the templates
  atAGlance: 'At a glance',
  facts: 'Facts',
  glanceOpens: 'Opens',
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

  // the conversion page's privacy block (shared text, Page templates)
  privacyConvert: 'Private by design',
  privacyConvertText:
    'Online converters upload your file to a server you know nothing about. GladOffice converts it inside your browser, on your own device; nothing is sent anywhere. There is no account, no tracking and no analytics.',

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
