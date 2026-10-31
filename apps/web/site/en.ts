// SPDX-License-Identifier: Apache-2.0
// The About, Privacy and not-found pages (docs/spec/site-pages.md): English defines the keys; every
// other page language is checked against them. {placeholders} become links or values.
export const en = {
  // shared
  openApp: 'Open GladOffice',
  navAbout: 'About',
  navPrivacy: 'Privacy',
  navLicenses: 'Licences & credits',
  /** the style site (gladoffice.com/styles): a page per visual style */
  navStyles: 'Styles',
  opensInNewTab: 'opens in a new tab',

  // Not found (404.html)
  notFoundTitle: 'Page not found',
  notFoundText: 'There is nothing at this address. The link may be out of date or mistyped.',

  // About
  aboutTitle: 'About GladOffice',
  aboutDescription:
    'GladOffice is a free office suite that runs in your browser, with no account. Your files stay on your device.',
  aboutIntro: 'GladOffice is a free office suite that runs in your browser.',
  aboutApps:
    'It has documents, spreadsheets, presentations, PDF, design, web and app mockups, and code and text.',
  aboutNoAccount: 'No account needed.',
  aboutOffline: 'Works offline.',
  aboutLocal: 'Your files stay on your device.',
  aboutFormats: 'Opens and saves Word, Excel, PowerPoint and PDF files.',
  aboutAi: 'Optional AI with your own provider.',
  versionHeading: 'Version',
  version: 'Version {version}',
  licensesPointer: 'Source code, licences and permissions: {licenses}.',
  connectorPointer:
    'AI tools on your computer, such as Claude Code or Codex, can work in GladOffice through the {connector}.',
  licenseLink: 'Licence',
  thirdPartyNotices: 'Third-party notices',
  noticeLink: 'Notice',
  converterText:
    'The optional converter opens and saves older Office and OpenDocument files (doc, xls, ppt, odt, ods, odp and rtf) using LibreOffice, built for WebAssembly, which is licensed under the Mozilla Public License 2.0. Its source code: {libreoffice}. Our changes to it and the scripts that build it: {buildScripts}.',
  contactHeading: 'Contact',
  contactText: 'Questions and suggestions are welcome at {email}.',
  privacyPointer: 'How GladOffice handles your data: {privacy}.',

  // Licences & credits
  licensesTitle: 'Licences & credits',
  licensesDescription:
    'Licences, permissions and credits for GladOffice, its libraries and the works you make with it.',
  openSourceHeading: 'Open source',
  openSourceText:
    'GladOffice is open source under the MIT licence: {license}. Source code: {github}. Third-party components keep their own licences.',
  ownershipHeading: 'Your files are yours',
  ownershipText: 'The documents and other works you make are your own. We claim no rights in them.',
  permissionHeading: 'Additional permission alongside the Apache-2.0 licence',
  permissionText:
    'Beyond the MIT licence, documents, slides, sites, videos, music and other works you make with GladOffice’s templates, pictures, icons, music and sounds may be used for any purpose, including commercial use, without attribution and without including any licence notice.',
  permissionScope:
    'This permission is about your works. Fonts and third-party components keep their own licences.',
  templatesHeading: 'Templates',
  templatesText: 'GladOffice’s templates are made by its contributors with the help of AI.',
  templatesGallery:
    'The website templates of the TheGallery collection are adapted from TheGallery by Kyle Provost (MIT licence, copyright 2026 Kyle Provost), also made with the help of AI. All templates are MIT licensed, with the additional permission above for the works you make with them.',
  picturesHeading: 'Pictures',
  picturesText:
    'GladOffice’s pictures are made by its contributors with the help of AI and are dedicated to the public domain under CC0 1.0 Universal.',
  picturesGallery:
    'The pictures of the TheGallery website templates are drawn from the sites’ own code and are MIT licensed: TheGallery, copyright 2026 Kyle Provost. Thank you. The full credit and licence are in {notice}.',
  iconsHeading: 'Icons',
  iconsText:
    'Phosphor Icons is a third-party icon library under the MIT licence. Its full licence is in {notices}.',
  fontsHeading: 'Fonts',
  fontsText:
    'All font families included in GladOffice are licensed under the SIL Open Font License (OFL) or Apache 2.0. Embedding them in documents is allowed. Reserved Font Names and any local renaming are documented in {notice} and the font licences in {notices}. OFL font files may not be sold on their own.',
  musicHeading: 'Music and sounds',
  musicIntro:
    'The music and sounds in GladOffice are kept as scores or as synthesis parameters in code, not as recordings.',
  musicScores:
    'A .gladmusic file holds note data: notes, rhythm and instrument choice. The score files of both the original pieces and the classical pieces are CC0 1.0 Universal; see {scoreLicense}.',
  musicSources:
    'Classical scores come from public-domain prints and CC0 or public-domain encodings. Thank you to OpenScore, PDMX, Mutopia and the other sources listed in {notice}.',
  musicSynth:
    'Sound is generated in your browser by GladOffice’s synthesizer (Apache-2.0 code). Instrument sounds are parameter files of that synthesizer, part of the Apache-2.0 software, fitted to CC0 or public-domain recordings that do not ship. Sources are in {notice} and {assets}.',
  musicEffects:
    'Sound effects are generated by the synthesizer from synthesis parameters defined in code (Apache-2.0). Some of these parameters were derived by analysing reference recordings, which do not ship; see “Sound effects analysed from recordings” in {assets}.',
  musicExports:
    'Music and sounds you export or put in your decks are your works under the additional permission above. This includes MP3, WAV, FLAC, M4A, PDF/PNG/SVG scores and videos.',
  builtOnHeading: 'Built on and source code',
  builtOnIntro:
    'GladOffice mainly uses the following third-party engines and libraries (among others):',
  builtOnSvelte: 'Svelte (almost all of the interface, except Sheets);',
  builtOnText:
    'GenOffice by Mainfunc, Inc. (Genspark), Apache-2.0 (the document editor, and the engines that read, write and convert .docx, .xlsx and .pptx files);',
  builtOnDocs: 'Tiptap and ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc and Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract and QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX and Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow and tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz and Mediabunny (layout, fonts and video);',
  enginesText:
    'Their licences and credits are in {notices}; further acknowledgements are in {notice}.',
  mtxText:
    'The MicroType Express (MTX) decoder is under MPL-2.0. Its source is in the repository at {mtx}.',
  trademarksHeading: 'Statement',
  trademarksText:
    'GladOffice is an independent project. It is not affiliated with Microsoft, Adobe, Genspark or any other company or organization. Word, Excel, PowerPoint, PDF and other names mentioned are trademarks of their respective owners and are used only to describe file format compatibility.',
  sourceStatementText:
    'This project has not disassembled or reverse-engineered any proprietary, closed-source software. All external code and libraries it uses are free and open source, under permissive licences (such as MIT, Apache 2.0 and BSD) or weak copyleft licences (MPL 2.0); it uses no code under strong copyleft licences such as the GPL, AGPL or LGPL.',
  copyrightHeading: 'Copyright concerns',
  copyrightText:
    'If you have a copyright concern, please contact {email} with the item and the details so we can investigate.',
  scoreLicenseLink: 'Score licence (CC0 1.0)',
  assetModificationsLink: 'Asset modifications',

  // Connector (connector.html)
  connectorTitle: 'GladOffice connector',
  connectorDescription:
    'Install the GladOffice connector, the small program that lets AI tools on your computer work with GladOffice.',
  connectorIntro:
    'AI tools on your computer, such as Claude Code, Codex or Cursor, work with GladOffice through a small program on the same computer: the GladOffice connector. A web page or a browser extension cannot be that program, so you install it once, outside the browser.',
  connectorInstallHeading: 'Install',
  connectorNode:
    'The connector needs Node.js 22.12 or newer. Run the command for your system in a terminal: it connects your browsers and your AI tools in one step.',
  connectorMacLinux: 'macOS and Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Developers (npm)',
  connectorAfter:
    'Then restart the AI tools that were already running, so they find the connector, and select Try again in the GladOffice browser extension.',
  connectorRemoveHeading: 'Remove',
  connectorRemove: 'To disconnect your browsers and AI tools again, run:',
  connectorReleases:
    'The install scripts are part of each GladOffice release ({releases}). They check for Node.js and then run the setup command above.',
  copy: 'Copy',
  copied: 'Copied',

  // Privacy
  privacyTitle: 'Privacy',
  privacyDescription:
    'GladOffice collects nothing about you. Your documents never leave your device.',
  privacyIntro:
    'GladOffice runs in your browser. We collect nothing about you, and your documents never leave your device.',
  noneHeading: 'What we don’t have',
  noneAnalytics: 'No analytics or statistics of any kind.',
  noneTracking: 'No advertising, and no tracking by social media plugins.',
  noneAccounts: 'No accounts.',
  noneCookies:
    'No cookies or similar data sent to a server. What GladOffice keeps in your browser (settings such as language and theme, recent files, recovery copies) is only there to make the app work: it stays in your browser, is never synced between devices, and is deleted when you clear your browser data for this site. The site itself is static; the app runs locally in your browser.',
  noneFonts:
    'No external fonts. All fonts are hosted on our own domain; we do not use Google Fonts or any other font service.',
  noneResources:
    'No external resources. Templates and other files are hosted on our own domain; we do not hotlink or embed content from other sites.',
  documentsHeading: 'Your documents',
  documentsText:
    'The documents you open, create and edit never leave your device. The list of recent files and the recovery copies that protect unsaved work are kept in your browser’s storage (IndexedDB). The offline cache holds only the app, templates and fonts, never your documents.',
  aiHeading: 'AI',
  aiText:
    'AI is off by default. Only after you configure your own AI provider and press Send does content go, directly from your browser, to that provider, under its privacy policy. There is no server of ours in between, and your keys stay on your device.',
  externalHeading: 'External content in documents',
  externalText:
    'Pictures that a document links from other sites are not loaded: GladOffice shows a placeholder or a link instead, so opening a document never contacts another site.',
  logsHeading: 'Server logs',
  logsText:
    'The site is static pages hosted on Cloudflare; we run no server of our own and keep no access logs. To deliver pages and block attacks, Cloudflare processes technical details of each visit (such as IP address and browser details, and a security cookie when needed) under {cloudflarePolicy}, not under our control. We have switched off every optional Cloudflare statistics feature (such as Web Analytics and browser performance insights), and our pages carry no analytics script of any kind; the dashboard shows only the platform’s built-in totals, never individual visitors.',
  cloudflarePolicy: 'its own privacy policy',
  logsOtherSites:
    'Our other sites under gladoffice.com (the template sites, tmpl…; the font sites, font…; the picture sites, img…) and the files of the document converter are hosted the same way.',
  extensionHeading: 'Browser extension and AI tools on your computer',
  extensionText:
    'The GladOffice browser extension is optional. It runs only on gladoffice.com, asks for a single permission (to talk to a program on your computer), collects nothing and sends nothing to the internet. It only passes messages between the GladOffice page and the GladOffice command-line tool on your computer, through which an AI tool you run yourself can read and edit the documents open in the page. Nothing connects until you allow it on the page; while a tool is connected the page says so, and you can disconnect at any time. The desktop app accepts the same connections, only from your own computer. What such a tool sends on to its AI provider is up to that tool and that provider.',
  desktopHeading: 'Desktop and mobile apps, command line',
  desktopText:
    'The desktop and mobile apps and the command-line tool collect nothing. In the apps, AI works as described above, except that requests go out from the app rather than from a browser, and keys you choose to remember are kept in the system’s secure storage. The command-line tool makes no network requests of its own.',
  changesHeading: 'Changes',
  changesText: 'When this page changes, we update the date at its end.',
  questionsHeading: 'Suggestions and questions',
  questionsText:
    'Suggestions and questions are welcome as issues and discussions on GitHub ({github}) or by email to {email}.',
  updated: 'Last updated: {date}',
}

export type SiteKey = keyof typeof en
export type SiteStrings = Record<SiteKey, string>
