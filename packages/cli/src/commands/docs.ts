// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'
import { BATCH_OPTIONS } from '../batch'
import { FINGERPRINT_OPTION } from '../fingerprint'
import { EMBED_FONTS_OPTION } from '../embed-fonts'

export const docsCommand: CommandDef = {
  name: 'docs',
  summary: 'Read or edit a .docx with the same ops the in-app AI uses.',
  usage: 'docs <read|apply|check> <file.docx> [options]',
  options: [
    FAIL_ON_OPTION,
    { name: 'password', value: 'pw', description: 'password of an encrypted .docx (kept on save)' },
    { name: 'range', value: 'a-b', description: 'read: block index range (default: all)' },
    { name: 'html', description: 'read: also return the range as restricted HTML' },
    { name: 'full', description: 'read: whole block text instead of a 200-character preview' },
    {
      name: 'max-chars',
      value: 'n',
      description: 'read: preview length per block (default 200); clipped text ends in …(+n chars)',
    },
    {
      name: 'comments',
      description:
        'read: list every comment (id, author, date, parent id, anchored block and text, resolved state) for replyComment / resolveComment / deleteComment',
    },
    {
      name: 'revisions',
      description:
        'read: list pending tracked changes (ids for acceptChanges / rejectChanges, type, author, block index, text)',
    },
    {
      name: 'styles',
      description:
        'read: list the styles defined in the document (ids for applyStyle / defineStyle, type, parent, usage count)',
    },
    {
      name: 'header-footer',
      description: 'read: the header and footer text per variant ({PAGE} / {NUMPAGES} tokens)',
    },
    {
      name: 'texts',
      description: 'read: instead every text, with marks for its formatting, for writeTexts',
    },
    {
      name: 'sections',
      description:
        'read: page setup per section (paper, orientation, margins, columns, block range) for setPageSetup',
    },
    {
      name: 'fields',
      description:
        'read: list the fields (SEQ, REF, DATE, PAGE, TOC …) of the body with their block index (lastBlockIndex: where one over several blocks ends) and of headers and footers with their part, not those in notes: instruction, cached result and whether Word recomputes it on open',
    },
    {
      name: 'notes',
      description: 'read: list footnotes and endnotes (ids for deleteNote, anchored block index)',
    },
    {
      name: 'ops',
      value: 'file',
      description:
        'apply: JSON array of ops (apply_ops entries, plus insertContent / replaceBlocks with an html field, insertImage / insertPicture / insertTextBox, insertChart / editChart, insertSmartArt / editSmartArt, setHeaderFooter, setPageSetup / insertSectionBreak, setWatermark, defineStyle, addComment / replyComment / resolveComment / deleteComment, acceptChanges / rejectChanges, insertFootnote / insertEndnote / deleteNote); "-" reads stdin. See `gladoffice guide docs`.',
    },
    {
      name: 'track',
      description:
        'apply: record content edits as tracked changes (author: --author, default "AI Assistant"); an edit that cannot be recorded (headers, notes, page setup) says so in its answer',
    },
    {
      name: 'author',
      value: 'name',
      description:
        'apply: author of the tracked changes (--track), and of comments and replies whose op names none',
    },
    {
      name: 'dry-run',
      description: 'apply: run the batch in memory and report each step without writing',
    },
    ...BATCH_OPTIONS,
    FINGERPRINT_OPTION,
    { name: 'out', value: 'path', description: 'apply: write here instead of in place' },
    { ...EMBED_FONTS_OPTION, description: `apply: ${EMBED_FONTS_OPTION.description}` },
    {
      name: 'force',
      description: 'apply: overwrite an existing --out file',
    },
  ],
  run: (args, ctx) => import('./docs-run').then((m) => m.run(args, ctx)),
}
