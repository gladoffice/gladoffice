// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { CommandDef } from '../registry'
import { FAIL_ON_OPTION } from '../check'
import { BATCH_OPTIONS } from '../batch'
import { FINGERPRINT_OPTION } from '../fingerprint'
import { READ_UNITS } from '../length-units'
import { EMBED_FONTS_OPTION } from '../embed-fonts'

export const slidesCommand: CommandDef = {
  name: 'slides',
  summary:
    'Read, edit or audit a .pptx with the ops and layout audit the in-app AI uses; check the accessibility of a deck, an outline or page spec; rebuild one slide from its spec.',
  usage:
    'slides <read|apply|audit|replace> <file.pptx> [options] | slides check <file.pptx|outline.json|page.json>',
  options: [
    FAIL_ON_OPTION,
    { name: 'password', value: 'pw', description: 'password of an encrypted .pptx (kept on save)' },
    {
      name: 'slide',
      value: 'n',
      description: 'read/audit/check: only this 0-based slide; replace: the slide to rebuild',
    },
    {
      name: 'full',
      description: 'read: whole text and every table row instead of previews, plus speaker notes',
    },
    {
      name: 'texts',
      description: 'read: instead every text, with marks for its formatting, for writeTexts',
    },
    {
      name: 'layouts',
      description:
        'read: also list the deck layouts (name, index, path, placeholders, elements) and masters, for addSlideWithLayout and target.part',
    },
    {
      name: 'max-chars',
      value: 'n',
      description:
        'read: preview length per text element (default 300); clipped text ends in …(+n chars)',
    },
    {
      name: 'units',
      value: 'unit',
      description: `read: report box and slide size lengths in ${READ_UNITS.join(', ')} (default emu; px at 96 dpi)`,
    },
    {
      name: 'brief',
      value: 'text|file',
      description:
        "audit: the user's words, or a text file of them: adds the design review's fact check (detail.facts) and detail.measures",
    },
    { name: 'ops', value: 'file', description: 'apply: JSON ops file, or "-" for stdin' },
    { name: 'spec', value: 'file', description: 'replace: the one-page spec file to build' },
    {
      name: 'outline',
      value: 'file',
      description:
        'check <page.json> / replace: the outline the page is checked against (default: outline.json beside the page file or one folder up)',
    },
    {
      name: 'dry-run',
      description: 'apply, replace: validate and print the plan without writing',
    },
    ...BATCH_OPTIONS,
    FINGERPRINT_OPTION,
    { name: 'out', value: 'path', description: 'apply: write here instead of in place' },
    { ...EMBED_FONTS_OPTION, description: `apply: ${EMBED_FONTS_OPTION.description}` },
    {
      name: 'force',
      description: 'apply: overwrite an existing --out file',
    },
    {
      name: 'page',
      value: 'n',
      description:
        "check <page.json>: the 0-based outline entry the page is checked against (default: the file's position among its folder's page files)",
    },
  ],
  run: (args, ctx) => import('./slides-run').then((m) => m.run(args, ctx)),
}
