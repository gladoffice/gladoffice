// SPDX-License-Identifier: Apache-2.0
/**
 * Guides per surface (docs/spec/agent-editors.md, Guides per surface): the command line
 * and the MCP server print the same guides, each naming only what its reader can call.
 * Guide sources mark a passage for one surface with `<!-- cli -->…<!-- /cli -->` or
 * `<!-- mcp -->…<!-- /mcp -->`; the op references the app's assistant shares (pptx-ops)
 * name the app's own tools, which `outsideApp` rewrites. The MCP server then turns every
 * remaining `gladoffice …` command into its tool call (mcp/wording.ts).
 */

export const SURFACES = ['cli', 'mcp'] as const
export type Surface = (typeof SURFACES)[number]

/** The text for one surface: the other surface's passages and licence comments dropped. */
export function surfaceVariant(text: string, surface: Surface): string {
  const other = surface === 'cli' ? 'mcp' : 'cli'
  return text
    .replace(/^<!--\s*SPDX-License-Identifier[^>]*-->\s*\n?/gm, '')
    .replace(new RegExp(`<!-- ${other} -->[\\s\\S]*?<!-- /${other} -->`, 'g'), '')
    .replace(new RegExp(`<!-- /?${surface} -->`, 'g'), '')
    .replace(/\n{3,}/g, '\n\n')
}

type Wording = string | Record<Surface, string>

/**
 * The app assistant's tools named in the shared slides op reference (pptx-ops), and what
 * a command-line or MCP agent uses instead. Longer phrases come first.
 */
const IN_APP: [string, Wording][] = [
  [
    'follow up with `execute_slide_script` when content must be re-laid out',
    'follow up with `setTransform` ops when content must be re-laid out',
  ],
  [
    'prefer `execute_slide_script`, which computes from live geometry',
    'use the `alignElements` and `distributeElements` ops',
  ],
  [' or an `execute_slide_script` `els` entry', ''],
  [
    'use `generate_deck`;',
    {
      cli: 'build it from a deck spec (`gladoffice guide slides spec`);',
      mcp: 'build it from a deck spec (create_pptx, or deck_start for a designed deck);',
    },
  ],
  [
    'use insert_web_image instead',
    {
      cli: 'use an image element of a page spec (`gladoffice slides replace --spec`) instead',
      mcp: 'use an image element of a page spec (slides_replace) instead',
    },
  ],
  [
    'use replace_image instead',
    {
      cli: 'use an image element of a page spec (`gladoffice slides replace --spec`) instead',
      mcp: 'use an image element of a page spec (slides_replace) instead',
    },
  ],
  [
    'The model inserts images through\n`insert_web_image` (URL) so the main process downloads and center-crops them.',
    "Outside the app a picture goes in as a page spec's image element (a URL or a file), which the builder downloads and center-crops.",
  ],
  [
    'The model uses `replace_image` with a URL.',
    'Outside the app, rebuild the slide from a page spec with the new picture.',
  ],
  [
    '(use generate_deck/regenerate_slide)',
    {
      cli: '(`gladoffice create --type pptx --spec`, `gladoffice slides replace`)',
      mcp: '(create_pptx, slides_replace)',
    },
  ],
  ['(use set_slide_background)', "(a page spec's background image)"],
  [
    'not usable from `apply_ops`',
    { cli: 'not usable from `gladoffice slides apply`', mcp: 'not usable from slides_apply' },
  ],
  ['checked by apply_ops before the batch runs', 'checked before the batch runs'],
  ['needs a web_search in this conversation', 'needs figures from a web search you ran'],
  [' (both come from the comments pane data)', ''],
  ['`read_slide`', { cli: '`gladoffice slides read`', mcp: 'slides_read' }],
  // the Docs assistant's readers, named by the shared docs op schemas and tool outputs
  ['get_document_context (or read_blocks)', { cli: '`gladoffice docs read`', mcp: 'docs_read' }],
  ['get_document_context', { cli: '`gladoffice docs read`', mcp: 'docs_read' }],
  ['read_comments', { cli: '`gladoffice docs read --comments`', mcp: 'docs_read with comments' }],
  [
    'read_revisions',
    { cli: '`gladoffice docs read --revisions`', mcp: 'docs_read with revisions' },
  ],
  ['read_notes', { cli: '`gladoffice docs read --notes`', mcp: 'docs_read with notes' }],
  // the PDF assistant's readers and its in-place text tool, named by the shared PDF op texts
  [
    'as pdf_pages_list reports',
    { cli: 'as `gladoffice pdf read --with sizes` reports', mcp: 'as pdf_read with sizes reports' },
  ],
  [
    'from pdf_notes_list',
    { cli: 'from `gladoffice pdf read --with notes`', mcp: 'from pdf_read with notes' },
  ],
  ['pdf_fields_list', { cli: '`gladoffice pdf read` (detail.fields)', mcp: 'pdf_read (fields)' }],
  [
    'pdf_attachments_list',
    { cli: '`gladoffice pdf read --with attachments`', mcp: 'pdf_read with attachments' },
  ],
  ['; use pdf_text_insert to add text to the page content itself', ''],
  // the image editor's library search (its op notes name the app's tool)
  ['picture_search', { cli: '`gladoffice design pictures`', mcp: 'design_pictures' }],
  // the built-in sounds' search, named by the design and audio ops
  [
    'sound_search',
    {
      cli: '`gladoffice guide audio sounds --query <words>`',
      mcp: 'guide("audio", "sounds") with query',
    },
  ],
  // the design critic's guide: measuring needs the browser's fonts, which only the app has
  [' (measure_text first)', ''],
  // the design critic's colour advice: the app's restyle_design is no tool outside it
  [
    'restyle_design maps a design onto a palette',
    'the recolorDesign op maps a design onto a palette, recolorDeck a whole .pptx',
  ],
]

/** The slides op reference with the app's own tools replaced by what this surface offers. */
export function outsideApp(text: string, surface: Surface): string {
  let out = text
  for (const [from, to] of IN_APP)
    out = out.split(from).join(typeof to === 'string' ? to : to[surface])
  return out
}

/** The app assistant's tool names an outside agent must never be told to call. */
export const IN_APP_TOOLS = [
  'read_slide',
  'execute_slide_script',
  'generate_deck',
  'regenerate_slide',
  'insert_web_image',
  'replace_image',
  'set_slide_background',
  'web_search',
  'get_document_context',
  'read_comments',
  'read_revisions',
  'read_notes',
  'check_accessibility',
  'measure_text',
] as const
