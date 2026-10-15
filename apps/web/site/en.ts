// SPDX-License-Identifier: Apache-2.0
// The About and Privacy pages (docs/spec/site-pages.md): English defines the keys; every
// other page language is checked against them. {placeholders} become links or values.
export const en = {
  // shared
  openApp: 'Open GladOffice',
  navAbout: 'About',
  navPrivacy: 'Privacy',
  otherLanguages: 'This page in other languages',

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
  sourceHeading: 'Source code and licence',
  sourceText: 'GladOffice is open source. The source code is on GitHub: {github}.',
  licenseText:
    'GladOffice’s own code is under the MIT License; parts that come from other projects keep their own licences.',
  licenseLink: 'Licence',
  thirdPartyNotices: 'Third-party notices',
  noticeLink: 'Notice',
  contactHeading: 'Contact',
  contactText: 'Questions and suggestions are welcome at {email}.',
  privacyPointer: 'How GladOffice handles your data: {privacy}.',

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
    'AI is off by default. Only after you configure your own AI provider and press Send does content go, directly from your browser, to that provider, under its privacy policy. The same holds for the decision service (Jev through OpenRouter) if you choose it in the AI settings. There is no server of ours in between, and your keys stay on your device.',
  externalHeading: 'External content in documents',
  externalText:
    'Pictures that a document links from other sites are not loaded: GladOffice shows a placeholder or a link instead, so opening a document never contacts another site.',
  logsHeading: 'Server logs',
  logsText:
    'The site is static pages hosted on Cloudflare; we run no server of our own and keep no access logs. To deliver pages and block attacks, Cloudflare processes technical details of each visit (such as IP address and browser details, and a security cookie when needed) under {cloudflarePolicy}, not under our control. We have switched off every optional Cloudflare statistics feature (such as Web Analytics and browser performance insights), and our pages carry no analytics script of any kind; the dashboard shows only the platform’s built-in totals, never individual visitors.',
  cloudflarePolicy: 'its own privacy policy',
  logsOtherSites:
    'The template site ({templates}), the font site ({fonts}) and the files of the document converter are hosted the same way.',
  desktopHeading: 'Desktop app and command line',
  desktopText:
    'The desktop app and the command-line tool collect nothing. The command-line tool goes online only for the Jev decision service, and only when you configure it.',
  changesHeading: 'Changes',
  changesText: 'When this page changes, we update the date at its end.',
  questionsHeading: 'Suggestions and questions',
  questionsText:
    'Suggestions and questions are welcome as issues and discussions on GitHub ({github}) or by email to {email}.',
  updated: 'Last updated: {date}',
}

export type SiteKey = keyof typeof en
export type SiteStrings = Record<SiteKey, string>
