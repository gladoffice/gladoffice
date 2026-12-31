// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { STYLE_PROMPT_CHOICES } from '../commands/guide'
import { KINDS } from '../commands/design'
import { PICTURE_TYPES } from '@gladoffice/templates/picture-records'
import { OPS_JSON, READ_THEN_APPLY, type ToolSpec } from './tool-spec'

/** The table's design tools: designs, styles, templates, pictures, content and text (in table order). */
export const DESIGN_TOOLS: ToolSpec[] = [
  {
    name: 'design_read',
    command: 'design',
    verb: 'read',
    readOnly: true,
    description:
      'Pages and elements of a GladOffice design (.glad: Design, Website & App, Slides, Video): ids, roles, section kinds, post metadata, geometry in page px, text styles, fills, image sources (data URLs summarized), alt text and {{field}} placeholders; a video also its timeline. design_apply ops use these ids and page indexes.',
    positionals: [{ key: 'file', description: 'path of the .glad file or .glad folder' }],
    options: ['page', 'masters'],
  },
  {
    name: 'design_apply',
    command: 'design',
    verb: 'apply',
    description:
      'Edit a .glad design with a batch of ops (including element and page roles, section kinds, image alt and website posts). Ops are listed in guide("design"); read guide("design", <group>) for their fields. ' +
      READ_THEN_APPLY +
      'detail.check holds the template validator verdict; ops that add validator errors are refused.',
    positionals: [{ key: 'file', description: 'path of the .glad file or .glad folder' }],
    options: [
      {
        key: 'ops',
        kind: OPS_JSON,
        typed: 'design-ops',
        description: 'JSON array of design ops, every entry with "op"',
        required: true,
      },
      'fingerprint',
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'design_check',
    command: 'design',
    verb: 'check',
    images: true,
    description:
      'Check a .glad design: the template validator (errors, warnings), layout and type issues (overflow, overlap, contrast, size, alignment, spacing, orphans, pictures) and video motion, each with page px, ids and a fix (guide design check). Run it before a page is done. overlay boxes and numbers the issues on each page.',
    positionals: [{ key: 'file', description: 'path of the .glad file or .glad folder' }],
    options: [
      'page',
      { key: 'overlay', description: 'directory for the overlay PNGs' },
      {
        key: 'brief',
        description:
          "the user's words (text or a text file path): adds the fact check (facts) and measures to compare rounds",
      },
    ],
  },
  {
    name: 'design_create',
    command: 'design',
    verb: 'create',
    description:
      'Create a .glad design from a template (an installed library id or a template .json path; images are inlined) or an empty page of a given size. With style, the result carries detail.stylePrompt. Then design_read for ids and design_apply to fill it.',
    options: [
      'template',
      'blank',
      { key: 'data', kind: 'inline-json' },
      'name',
      { key: 'kind', choices: [...KINDS, 'website'] },
      {
        key: 'design_md',
        option: 'design-md',
        kind: 'inline-md',
        stem: 'DESIGN',
        description:
          "a project's DESIGN.md text: its tokens (colours, fonts, corners) become the theme",
      },
      'style',
      { key: 'out', description: 'output .glad path', required: true },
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
      'Read a visual style reference as Markdown (English) before designing in that style. An unknown id answers with the closest ids (detail.closest). Does not change any file.',
    positionals: [{ key: 'style', description: 'the style id, for example woodcut' }],
    options: [{ key: 'kind', choices: STYLE_PROMPT_CHOICES }, 'lang'],
  },
  {
    name: 'design_templates',
    command: 'design',
    verb: 'search',
    readOnly: true,
    description:
      'Search the template catalogue (any language): ids, name, category, size, pages, tags; the first with page roles.',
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
      {
        key: 'lang',
        description:
          "the query's language (en, fr, zh, zh-TW, ja, ko, es…): templates named in it come first; default en",
      },
      'limit',
    ],
  },
  {
    name: 'design_pictures',
    command: 'design',
    verb: 'pictures',
    readOnly: true,
    images: true,
    description:
      'Find real pictures in the GladOffice picture library for a topic in any language: id, description, kind (photo, illustration, cut-out), size, aspect and local path. Give the path to slides_apply addPicture bytes, or the path or id as an image src in design_apply.',
    positionals: [{ key: 'query', description: 'what the picture shows, any language' }],
    options: [
      { key: 'orientation', choices: ['landscape', 'portrait', 'square'] },
      { key: 'type', choices: PICTURE_TYPES },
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
    name: 'design_apply_template',
    command: 'design',
    verb: 'apply-template',
    description:
      "Apply a library template to a .glad design. sample_content, or an empty design, takes the template whole; a document with content is refused (restyle it with design_apply and recolorDesign, or lay its content out on another template with design_write). A template page number takes one page of it instead: added with its sample content after page (an empty page is replaced), or with layout its layout on page, keeping that page's content.",
    positionals: [{ key: 'file', description: 'path of the .glad file or .glad folder' }],
    options: [
      {
        key: 'template',
        description: 'a template id from design_templates (or a template .json path)',
        required: true,
      },
      'sample-content',
      { key: 'template_page', option: 'template-page', kind: 'integer', min: 1 },
      {
        key: 'page',
        description:
          'with a template page: the 0-based page it goes after (default: the last) or, with layout, the page it lays out',
      },
      'layout',
      'dry-run',
      'out',
      'force',
    ],
  },
  {
    name: 'design_write',
    command: 'design',
    verb: 'write',
    description:
      "Write a whole presentation, website, app or design as content by role, never layout: one entry per page (outline first) with its role and its title, body, bullets, cta, stats, items or people. Laid out with template (from design_templates, of the file's kind), else the file's own design. Pages without a role get one by the rules. Replaces every page.",
    positionals: [{ key: 'file', description: 'path of the .glad file or .glad folder' }],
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
        description: 'a template id from design_templates (or a template .json path)',
      },
      'dry-run',
      'out',
      'force',
      { key: 'embed_fonts', option: 'embed-fonts', description: 'all, or families a,b' },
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
      'Edit a plain text file with a batch of ops: replaceLines, insert, replaceText (exact text or regex, unique unless all) and applyDiff (a unified diff). Line numbers are 1-based and live within the batch. The file keeps its line ending and BOM.',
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
  {
    name: 'text_diff',
    command: 'text',
    verb: 'diff',
    readOnly: true,
    description:
      'A unified diff from an older text file to a newer one (three lines of context), as text_apply applyDiff takes it.',
    positionals: [{ key: 'file', description: 'path of the newer text file' }],
    options: [{ key: 'from', description: 'path of the older text file', required: true }],
  },
  {
    name: 'text_list',
    command: 'text',
    verb: 'list',
    readOnly: true,
    description: 'One level of a project folder, folders first; skips .git and node_modules.',
    positionals: [{ key: 'folder', description: 'project folder' }],
    options: [{ key: 'path', description: 'subfolder, a/b' }],
  },
]
