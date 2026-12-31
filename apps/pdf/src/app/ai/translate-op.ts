// SPDX-License-Identifier: Apache-2.0
/**
 * `pdf_texts_write`, for the in-app agent and the command line
 * (docs/spec/translate-document.md, Outside agents).
 */
import type { KeptText } from '../../engine/translate';
import { opTool } from './op-schema';

export const PDF_TEXTS_WRITE_TOOL = opTool(
  'pdf_texts_write',
  'Write the translations in place. texts maps the ids of pdf_texts_read to the translations, with every <n>…</n> mark exactly once, moved with its words; lang is their language, such as fr. Translate the whole document in one call: the ids are stale after it, as after any edit. Texts left out stay. The letters get smaller where a translation is longer; the answer names the texts that do not fit even so, and those that stayed because they cannot be drawn anew.',
  {
    texts: {
      type: 'object',
      additionalProperties: { type: 'string' },
      minProperties: 1,
      description: 'Text by id.',
    },
    lang: {
      type: 'string',
      pattern: '^[A-Za-z]{2,3}(-[A-Za-z0-9-]+)?$',
      description: 'The language of the translation, such as fr or zh-TW.',
    },
  },
);

const NAMED = 20;
function list(texts: readonly (KeptText & { id?: string })[]): string {
  const named = texts
    .slice(0, NAMED)
    .map(
      ({ id, page, text }) =>
        `${id ? `${id} ` : ''}on page ${page} (${JSON.stringify(text.slice(0, 40))})`,
    );
  const more = texts.length > NAMED ? ` and ${texts.length - NAMED} more` : '';
  return named.join(', ') + more;
}

export const overflowNote = (texts: readonly (KeptText & { id: string })[]) =>
  `these texts overflow their places, shorten them: ${list(texts)}`;
export const keptNote = (texts: readonly KeptText[]) =>
  `these texts stayed as they were, as they cannot be drawn anew: ${list(texts)}`;
