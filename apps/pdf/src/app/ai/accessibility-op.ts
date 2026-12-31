// SPDX-License-Identifier: Apache-2.0
/**
 * `pdf_accessibility_set`: mends what the accessibility report names, for the in-app agent and the
 * command line (docs/spec/document-accessibility.md, Part C).
 */
import { fixProblem, type AccessibilityFix } from '../../engine/pdfdoc/accessibility-fix';
import { PdfAgentFailure } from './agent-failure';
import { opTool, pageIndices, schema, type SharedPdfOp } from './ops';

type FigureInput = { id: number; alt?: string; decorative?: boolean };

export const PDF_ACCESSIBILITY_OP: SharedPdfOp<AccessibilityFix> = {
  tool: opTool(
    'pdf_accessibility_set',
    'Set the Tab order of form fields and the alternative text of figures. tabOrder is the order the Tab key takes through the fields: structure (the tags of a tagged PDF), rows, or auto (structure where the tags hold every field of the page, else rows); it goes to pages, or without them to every page with fields and no Tab order. figures: each names a figure by its id in the accessibility report and gives alt, what the figure shows, or decorative true, which takes it out of the tags so that a screen reader passes over it; only a figure the report calls decorative: true can be one. Look at a figure before describing it.',
    {
      tabOrder: { type: 'string', enum: ['auto', 'structure', 'rows'] },
      pages: schema.pages(1000),
      figures: {
        type: 'array',
        minItems: 1,
        maxItems: 1000,
        items: {
          type: 'object',
          properties: {
            id: {
              type: 'integer',
              minimum: 1,
              description: 'The number of the figure in the accessibility report, 1 or more.',
            },
            alt: schema.text(2000),
            decorative: { type: 'boolean' },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
    },
    ['tabOrder', 'pages', 'figures'],
  ),
  needs: ['modify'],
  prepare(input, { doc, pageCount }) {
    const figures = input.figures as FigureInput[] | undefined;
    if (!input.tabOrder && (input.pages || !figures))
      throw new PdfAgentFailure('invalid', 'Give tabOrder, with or without pages, or figures.');
    for (const { id, alt, decorative } of figures ?? [])
      if (!!alt?.trim() === !!decorative)
        throw new PdfAgentFailure('invalid', `Figure ${id} needs either alt or decorative: true.`);
    if (new Set(figures?.map(({ id }) => id)).size !== (figures?.length ?? 0))
      throw new PdfAgentFailure('invalid', 'A figure is named twice.');
    const edit: AccessibilityFix = {
      ...(input.tabOrder ? { tabOrder: input.tabOrder as AccessibilityFix['tabOrder'] } : {}),
      ...(input.pages ? { pages: pageIndices(input.pages, pageCount) } : {}),
      ...(figures
        ? { figures: figures.map(({ id, alt }) => ({ id, ...(alt ? { alt: alt.trim() } : {}) })) }
        : {}),
    };
    const problem = fixProblem(doc, edit);
    if (problem) throw new PdfAgentFailure('invalid', `${problem}.`);
    const done = [input.tabOrder && 'the Tab order', figures && `${figures.length} figure(s)`];
    return { edit, done: `Set ${done.filter(Boolean).join(' and ')}.` };
  },
};
