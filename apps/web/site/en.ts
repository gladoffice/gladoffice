// SPDX-License-Identifier: Apache-2.0
// The About, Privacy and not-found pages (docs/spec/site-pages.md): English defines the keys; every
// other page language is checked against them. {placeholders} become links or values.

/**
 * The app in one sentence: Home's description, the install manifest's and the Linux packages'
 * (docs/spec/architecture.md, Site metadata › Head tags). English only: each of them takes one
 * language.
 */
export const APP_DESCRIPTION =
  'Privacy-first, open-source office app for web browser and desktop: docs, sheets, slides, PDF, design, video, images, music, etc. No sign-up, no tracking'

export const en = {
  // shared
  openApp: 'Open {brand}',
  navAbout: 'About',
  navPrivacy: 'Privacy',
  navLicenses: 'Licenses',
  /** the style site (gladoffice.com/styles): a page per visual style */
  navStyles: 'Styles',
  /** the Help site (gladoffice.com/help): apps, file formats and conversions */
  navHelp: 'Help',
  /** the developer docs (gladoffice.com/docs): file formats, the CLI, MCP and AI operations */
  navDocs: 'Docs',
  opensInNewTab: 'opens in a new tab',

  // Not found (404.html)
  notFoundTitle: 'Page not found',
  notFoundText: 'There is nothing at this address. The link may be out of date or mistyped.',

  // About
  aboutTitle: 'About {brand}',
  aboutDescription:
    'What this app is and what it does, which version is online, where its source code and licences are, and how to contact us.',
  aboutIntro: '{brand} is a free, open-source office suite for your browser and desktop.',
  aboutApps:
    'It has documents, spreadsheets, presentations, PDF, design, web and app mockups, video, images, vector drawings, music, audio, and code and text.',
  aboutNoAccount: 'No account needed, and no tracking.',
  aboutOffline: 'Works offline.',
  aboutLocal: 'Your files stay on your device.',
  aboutFormats: 'Opens and saves Word, Excel, PowerPoint and PDF files.',
  aboutAi:
    'Optional AI with your own provider. Text recognition, background removal, object removal and text to speech run on your device.',
  versionHeading: 'Version',
  version: 'Version {version}',
  licensesPointer: 'Source code, licences and permissions: {licenses}.',
  /** the licence line in the Styles, Help and Docs sites' footer; each {…} is a licence's link */
  footerLicence: 'Text {text} · Pictures {pictures} · Code {code}',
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
    'GladOffice is open source under the Apache License 2.0: {license}. Source code: {github}. Third-party components keep their own licences.',
  ownershipHeading: 'Your files are yours',
  ownershipText: 'The documents and other works you make are your own. We claim no rights in them.',
  permissionHeading: 'Additional permission for your works',
  permissionText:
    'In addition, documents, slides, sites, videos, music and other works you make with GladOffice’s templates, images, icons, music and sounds may be used for any purpose, including commercial use, without attribution and without including any licence notice.',
  permissionScope:
    'This permission is about your works. Fonts and third-party components keep their own licences.',
  templatesHeading: 'Templates',
  templatesText: 'GladOffice’s templates are made by its contributors with the help of AI.',
  websiteTextHeading: 'Website text and prompts',
  websiteText:
    'The text that appears only on GladOffice’s websites, the style descriptions on the Styles site and the articles on the Help site, is licensed under {ccBySa}. Text that also ships in the app or the command-line tool, such as the AI guides and the in-app help, is under the Apache License 2.0 with the code.',
  promptsText:
    'The prompts that the Styles site and the app give you to copy are dedicated to the public domain under {cc0}.',
  promptsCheck:
    'Check what AI makes from a prompt before you use it, including whether it infringes anyone’s rights.',
  picturesHeading: 'Images',
  picturesText:
    'GladOffice’s images are made by its contributors with the help of AI and are dedicated to the public domain under CC0 1.0 Universal.',
  illustrationsText:
    'Some of the people in the SVG asset library are drawings from four sets dedicated to the public domain under CC0 1.0: Humaaans and Open Peeps by Pablo Stanley, and Toon Characters 1 and Shape Characters by Kenney. Thank you to their authors. The drawings were re-cut and rigged for GladOffice, and the Open Peeps figures were coloured with its official palette. The source of each drawing is listed in {assets}.',
  iconsHeading: 'Icons',
  iconLibrariesText:
    'The icons come from third-party icon libraries: Phosphor Icons, Octicons and Fluent UI System Icons under the MIT licence, and Lucide under the ISC licence. Their full licences are in {notices}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract and QuickJS (PDF; Tesseract also recognises text in images);',
  builtOnCode: 'CodeMirror, marked, KaTeX and Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow and tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz and Mediabunny (layout, fonts and video);',
  builtOn3d: 'three.js (3D models and scenes);',
  builtOnPictures:
    'ONNX Runtime, U²-Net (removing image backgrounds) and MI-GAN (removing objects and blemishes; it was trained on the Places2 dataset, which the dataset’s authors offer for academic research and education);',
  builtOnUpscale:
    'Real-ESRGAN (upscaling pictures; its authors trained it on the DF2K and OST picture sets, and DIV2K, part of DF2K, is "made available for academic research purpose only");',
  builtOnSpeech:
    "Kokoro, CMUdict, jieba and pypinyin (offline text to speech; the training data of Kokoro's Chinese voices was licensed from LongMaoData);",
  builtOnSpeechToText: 'Whisper, Silero VAD and OpenCC (offline speech to text);',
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
    'No cookies or similar data sent to a server. What GladOffice keeps in your browser (your settings, such as language, theme and the name you give for comments; recent files; recovery copies) is only there to make the app work: it stays in your browser, is never synced between devices, and is deleted when you clear your browser data for this site. In Settings you can export your settings to a file, if you choose with the documents stored in your browser, and import them again; the file stays wherever you save it, and AI provider keys are never exported. The site itself is static; the app runs locally in your browser.',
  noneFonts:
    'No external fonts. All fonts are hosted on our own domain; we do not use Google Fonts or any other font service.',
  noneResources:
    'No external resources. Templates and other files are hosted on our own domain; we do not hotlink or embed content from other sites.',
  documentsHeading: 'Your documents',
  documentsText:
    'The documents you open, create and edit never leave your device. Besides what goes to an AI provider (below), there are three exceptions, and you start them all. When another website sends a file to GladOffice and you agree to open it, saving sends the edited file back to that website. The desktop app’s Phone remote sends the slides and your speaker notes to the phone over the local network, without encryption. When you publish a website, its files go to the service you chose (below). The list of recent files and the recovery copies that protect unsaved work are kept in your browser’s storage (IndexedDB). The offline cache holds only the app and the files it downloads from our own sites (templates, images, music and fonts, and the converter, text recognition data, AI models and voices once you have used them), never your documents.',
  aiHeading: 'AI',
  aiText:
    'AI is off by default. After you configure your own AI provider, content goes to it, directly from your browser, only when you press Send or start an AI command, such as Translate document, Check spelling or Generate a picture. Test connection and Use these settings send a short test. There is no server of ours in between, and your keys stay on your device. Text recognition, speech recognition, background removal, object removal with AI, Smart Upscale & Enhance, Smart Denoise and text to speech need no provider: they run on your device, with models and data downloaded from our own site the first time you use them, and what they process stays on your device.',
  externalHeading: 'External content in documents',
  externalText:
    'Images that a document links from other sites are not loaded: GladOffice shows a placeholder or a link instead, so opening a document never contacts another site. Embedded content that you add yourself in Design, Website & App and Slides, such as a video or a map, loads from its site only after you press Preview; a site you export loads it as usual. When you sign a document with a timestamp, only a fingerprint of the signature goes to the timestamp server you name.',
  publishHeading: 'Publishing a website',
  publishText:
    'When you press Publish, GladOffice sends the website’s files and your access token or sign-in straight from your device to the service you chose, Cloudflare or GitHub, and to no one else. When you press Sign in, or open or save the articles of a published website, GladOffice also talks straight to that service. Otherwise nothing is sent before you press Publish. Anyone can open the published site, and everyone can see the files of a public repository.',
  publishToken:
    'The token or sign-in is never part of a document or a settings backup. In the desktop app it is kept in your system’s keychain or, when there is none, only until you close the app; the command line keeps its sign-in in a file that only you can read. In the web app, which publishes only to GitHub, the token is kept in memory until you close or reload the page or, if you choose to remember it, unencrypted in this browser until you clear the site’s data. Forget token or Sign out removes it at any time.',
  publishKept:
    'The document remembers where the website is: for Cloudflare the account, name and address, for GitHub the repository, branch and folder. The repository also holds the document’s internal id and a list of the website’s files.',
  logsHeading: 'Server logs',
  logsText:
    'The site is static pages hosted on Cloudflare; we run no server of our own and keep no access logs. To deliver pages and block attacks, Cloudflare processes technical details of each visit (such as IP address and browser details, and a security cookie when needed) under {cloudflarePolicy}, not under our control. We have switched off every optional Cloudflare statistics feature (such as Web Analytics and browser performance insights), and our pages carry no analytics script of any kind; the dashboard shows only the platform’s built-in totals, never individual visitors.',
  cloudflarePolicy: 'its own privacy policy',
  logsOtherSites:
    'Our other sites under gladoffice.com (the template sites, tmpl…; the font sites, font…; the image sites, img…; the style site’s pictures, thumb… and preview…; the desktop app’s package repository, apt…) and the files of the document converter are hosted the same way.',
  extensionHeading: 'Browser extension and AI tools on your computer',
  extensionText:
    'The GladOffice browser extension is optional. It runs only on gladoffice.com, asks for two permissions (to talk to a program on your computer and to keep its own settings), collects nothing and sends nothing to the internet. It only passes messages between the GladOffice page and the GladOffice command-line tool on your computer, through which an AI tool you run yourself can read and edit the documents open in the page. Nothing connects until you allow it on the page; while a tool is connected the page says so, and you can disconnect at any time. The desktop app accepts the same connections, only from your own computer. What such a tool sends on to its AI provider is up to that tool and that provider.',
  extensionSees:
    'Once you have allowed such a tool, it reads without asking you again. That includes two lists. Your open tabs in GladOffice: each one’s name and type, whether it has unsaved changes, the formats it can be saved in, and what it is playing. Your recent files: each one’s name, type, size and the date it last changed, whether you starred it, and whether it is open. The lists hold nothing of what is in the files.',
  extensionOpenCheck:
    'A program on your computer that names a file by its full path can learn, without asking you, whether that file is open in GladOffice and has unsaved changes. This keeps it from writing over your work.',
  extensionLimitedUse:
    'GladOffice Bridge’s use of information complies with the Chrome Web Store User Data Policy, including the Limited Use requirements.',
  desktopHeading: 'Desktop and mobile apps, command line',
  desktopText:
    'The desktop and mobile apps and the command-line tool collect nothing. In the apps, AI works as described above, except that requests go out from the app rather than from a browser, and keys you choose to remember are kept in the system’s secure storage. The desktop app looks for a new version on GitHub, where its releases are published, about once a day, sending no identifier beyond its version number; in Updates & storage you can choose to be told first or not to check at all. The command-line tool downloads only pictures whose address you give it, and templates, music, pictures and text recognition files from our own sites when a command needs them; its verify-site command also reads the site you name and the list of releases on GitHub. Its publish and content commands connect to Cloudflare or GitHub with your access token when you run them, to publish a website or to read and save its articles.',
  changesHeading: 'Changes',
  changesText: 'When this page changes, we update the date at its end.',
  questionsHeading: 'Suggestions and questions',
  questionsText:
    'Suggestions and questions are welcome as issues and discussions on GitHub ({github}) or by email to {email}.',
  updated: 'Last updated: {date}',
}

export type SiteKey = keyof typeof en
export type SiteStrings = Record<SiteKey, string>
