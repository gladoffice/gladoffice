// SPDX-License-Identifier: Apache-2.0
// The developer docs' own words (docs/spec/docs-site.md, Languages): page titles, headings,
// labels and buttons. English is the source; a language's dictionary is `<lang>.ts` beside
// this file, written when its translation is delivered (tools/i18n-untranslated.mjs).
// `{version}` is a placeholder.

export default {
  // the section in the top bar and the breadcrumbs
  sectionName: 'GladOffice Docs',
  crumbDocs: 'Docs',
  breadcrumb: 'Breadcrumb',
  skipToContent: 'Skip to content',
  contents: 'Contents',
  onThisPage: 'On this page',

  // the home page
  homeTitle: 'GladOffice developer docs',
  homeDescription:
    'File formats, the command line, the MCP server and the AI operations of GladOffice, for developers and AI agents.',
  homeLead:
    'How GladOffice files are built, and how programs and AI agents read, write and edit them.',

  // the pages' titles and one-line descriptions
  fileFormats: 'File formats',
  fileFormatsText:
    'The .glad, .gladdoc, .gladsheet, .gladmusic and .gladsound formats, field by field.',
  versioning: 'Versions and compatibility',
  versioningText:
    'How versions work, what an older app does with a newer file and which version a writer writes.',
  samples: 'Sample files',
  samplesText: 'Small complete files of each format to download and open.',
  changelog: 'Format changelog',
  changelogText: 'What each version of each format added.',
  cli: 'Command line',
  cliText: 'Install the gladoffice command, then every command with its options.',
  mcp: 'MCP server',
  mcpText: 'Connect the MCP server, then every tool with its parameters and results.',
  ops: 'AI operations',
  opsText: 'Every operation the AI tools apply in each app, by group.',
  aiGuide: 'AI guide',
  aiGuideText: 'Writing GladOffice files, the design guide and the design check.',
  designGuide: 'Design guide',
  designCheck: 'Design check',

  // file formats
  jsonSchema: 'JSON Schema',
  pinnedSchema: 'Pinned to {version}',
  currentVersion: 'Current version',
  formatColumn: 'Format',
  versionColumn: 'Version',
  schemaColumn: 'JSON Schema',
  mediaTypeColumn: 'Media type',

  // samples
  sampleColumn: 'File',
  sampleKindMinimal: 'The smallest complete file',
  sampleKindFixture: 'A larger example',

  // the command line and the MCP server
  usage: 'Usage',
  options: 'Options',
  commands: 'Commands',
  tools: 'Tools',
  parameters: 'Parameters',
  results: 'Results',
  errors: 'Errors',
  nameColumn: 'Name',
  typeColumn: 'Type',
  requiredColumn: 'Required',
  descriptionColumn: 'Description',
  exitCodeColumn: 'Exit code',
  required: 'yes',
  readOnly: 'Read-only: changes no file.',
  writes: 'Writes files.',
  noParameters: 'No parameters.',
  resultEnvelope:
    'Every tool answers with one JSON object: `status`, `tool`, `summary` and, when there is more, `detail`. An error answers with `status` "error", a stable `code` from the table below, its `exit_code`, a `message` and, where there is one, a `suggestion`.',

  // the AI operations: each catalogue is named after its app (the shell's app names)
  examples: 'Examples',
  opsAudio: 'Audio',
  opsDesign: 'Design, Website & App, Video',
  opsDocs: 'Document',
  opsImage: 'Image',
  opsMusic: 'Music & Scores',
  opsPdf: 'PDF',
  opsSheets: 'Spreadsheet',
  opsSlides: 'Presentation',
  opsSvg: 'SVG',
  opsSubtitles: 'Subtitles',
  opsCodeText: 'Code & Text',

  // the not-found page
  notFoundTitle: 'Page not found',
  notFoundText: 'There is nothing at this address. The link may be out of date or mistyped.',
  notFoundHome: 'Go to the GladOffice docs',
}
