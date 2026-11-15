// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { STYLE_PROMPT_CHOICES } from '../commands/guide'
import { KINDS } from '../commands/design'
import { OPS_JSON, READ_THEN_APPLY, type ToolSpec } from './tool-spec'

/** The table's design tools: designs, styles, templates, pictures, content and text (in table order). */
export const DESIGN_TOOLS: ToolSpec[] = [
  {
    name: 'design_read',
    command: 'design',
    verb: 'read',
    readOnly: true,
    description:
      'Pages and elements of a GladOffice design (.glad: Design, Website & App, Slides, Video): element ids, type, geometry in page px, text with font and color, fills, image sources (data URLs summarized) and the {{field}} placeholders; a video also its timeline (scene lengths, element times, motions, audio clips). The ids and page indexes are what design_apply ops target.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: ['page'],
  },
  {
    name: 'design_apply',
    command: 'design',
    verb: 'apply',
    description:
      'Edit a .glad design with a batch of ops (elements, arrange, effects, tables and charts, animations, pages and slides, theme, sections, template fields; video timing and audio: guide("design", "video")), listed by name: read guide("design", <group>) for their fields first. ' +
      READ_THEN_APPLY +
      'Atomic: a rejected op writes nothing. The result reports the template validator verdict under detail.check; ops that add validator errors are refused and nothing is written. dry_run validates without writing.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'design-ops',
        description: 'JSON array of design ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'design_check',
    command: 'design',
    verb: 'check',
    readOnly: true,
    images: true,
    description:
      'Check a .glad design: the validator the template library uses in CI (errors, warnings) and layout and type issues (overflow, overlap, contrast, size, alignment, spacing, orphans, pictures), each with page px, ids and a fix (guide design check); video motion too. Run it before calling a page done. overlay writes a schematic of each page with the issues boxed and numbered and returns it.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      'page',
      { key: 'overlay', description: 'directory for the overlay PNGs' },
      {
        key: 'brief',
        description:
          "the user's words (text, or a text file path) for the design review's fact check: adds facts (notInBrief, missing) and measures {errors, notInBrief, missing, badness} to compare between rounds",
      },
    ],
  },
  {
    name: 'design_create',
    command: 'design',
    verb: 'create',
    description:
      'Create a .glad design from a template (a library id in a checkout of the GladOffice repository, or a template .json path; images are inlined) or an empty page of a given size. With style, the result carries the prompt of that style (detail.stylePrompt) to design in. Then design_read for the ids and design_apply to fill it.',
    options: [
      'template',
      'blank',
      'name',
      { key: 'kind', choices: [...KINDS] },
      {
        key: 'designMd',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners) become the theme",
      },
      'style',
      { key: 'out', description: 'output .glad path (required)', required: true },
      'force',
    ],
  },
  {
    name: 'style_prompt',
    command: 'guide',
    verb: 'style',
    fixed: ['--prompt'],
    readOnly: true,
    plainText: true,
    description:
      'Read a visual style reference as Markdown before designing in that style. Uses local stylepick data from a built checkout or GLADOFFICE_STYLEPICK_DATA. An unknown id answers with the closest ids (detail.closest). Does not change any file.',
    positionals: [{ key: 'style', description: 'the style id, for example woodcut' }],
    options: [{ key: 'kind', choices: STYLE_PROMPT_CHOICES }, 'lang'],
  },
  {
    name: 'template_search',
    command: 'design',
    verb: 'search',
    readOnly: true,
    description:
      'Search the template catalogue (repo checkout; any language): ids, name, category, size, pages, tags; the first with page roles.',
    positionals: [
      {
        key: 'query',
        description:
          'a topic, style or kind of document, in any language (required unless category is given)',
        optional: true,
      },
    ],
    options: [
      'category',
      {
        key: 'kind',
        choices: ['deck', 'design', 'site', 'app', 'video'],
        description: 'deck, design, site, app or video',
      },
      'limit',
    ],
  },
  {
    name: 'picture_search',
    command: 'design',
    verb: 'pictures',
    readOnly: true,
    images: true,
    description:
      'Find real pictures in the GladOffice picture library (repository checkout) for a topic in any language: id, description, kind (photo, illustration, cut-out), size, aspect and local path. Give the path to slides_apply addPicture bytes, or the path or id as an image src in design_apply.',
    positionals: [{ key: 'query', description: 'what the picture shows, any language' }],
    options: [
      { key: 'orientation', choices: ['landscape', 'portrait', 'square'] },
      {
        key: 'kind',
        choices: ['picture', 'texture', 'pattern', 'graphic', 'decoration', 'logo', 'any'],
        description:
          'texture, pattern, graphic, decoration, logo (logos and icons) or any; default: pictures of a subject',
      },
      { key: 'aspect', description: 'frame width/height (1.5, 16:9): that shape first' },
      'limit',
      'previews',
    ],
  },
  {
    name: 'apply_template',
    command: 'design',
    verb: 'apply-template',
    description:
      'Apply a library template to a .glad design. A document with content keeps it when the template is of its kind (deck, design, site, app), each text in a template slot of its role (no slot: the notes in a deck, a new page elsewhere). sampleContent, or an empty design, takes the template whole.',
    positionals: [{ key: 'file', description: 'path of the .glad' }],
    options: [
      {
        key: 'id',
        option: 'template',
        description: 'a template id from template_search (or a template .json path)',
        required: true,
      },
      { key: 'sampleContent', option: 'sample-content' },
      'out',
      'force',
    ],
  },
  {
    name: 'write_content',
    command: 'design',
    verb: 'write',
    description:
      "Write a whole presentation, website, app or design as content by role, never layout: one entry per page (outline first) with its role and its title, body, bullets, cta, stats, items or people. Laid out with template (from template_search, of the file's kind), else the file's own design. Pages without a role get one by the rules. Replaces every page.",
    positionals: [{ key: 'file', description: 'path of the .glad document' }],
    options: [
      {
        key: 'pages',
        option: 'content',
        kind: OPS_JSON,
        typed: 'content-pages',
        description: 'the pages, in order',
        required: true,
      },
      {
        key: 'template',
        description: 'a template id from template_search (or a template .json path)',
      },
      'out',
      'force',
    ],
  },
  {
    name: 'text_read',
    command: 'text',
    verb: 'read',
    readOnly: true,
    description:
      'A plain text file (code, Markdown, CSV, config) as numbered lines, with its line ending, byte-order mark and final-newline state. range narrows to lines a-b.',
    positionals: [{ key: 'file', description: 'path of the text file' }],
    options: ['range', 'max-lines'],
  },
  {
    name: 'text_apply',
    command: 'text',
    verb: 'apply',
    description:
      'Edit a plain text file with a batch of ops: replaceLines, insert, replaceText (exact text, unique unless all) and applyDiff (a unified diff). Line numbers are 1-based and live within the batch. Atomic; the file keeps its line ending and BOM.',
    positionals: [{ key: 'file', description: 'path of the text file' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'text-ops',
        description: 'JSON array of text ops, every entry with "op"',
        required: true,
      },
      'dry-run',
      'out',
      'force',
    ],
  },
]
