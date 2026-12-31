// SPDX-License-Identifier: Apache-2.0
/**
 * What a PDF tool call did, in a few words, for the dock's tool rows and change list
 * (docs/spec/pdf-agent.md, Context, summaries and confirmations).
 */

import { t, type Key } from '@/app/i18n.svelte';

type Input = Record<string, unknown>;

/** One-based page numbers as "1, 9", sorted and without repeats; null when absent. */
export function pageList(pages: unknown): string | null {
  if (!Array.isArray(pages)) return null;
  const numbers = [...new Set(pages.filter((page): page is number => Number.isSafeInteger(page)))];
  return numbers.length ? numbers.sort((a, b) => a - b).join(', ') : null;
}
/** A step summary string in the interface language (src/locales, aiSteps). */
type Within<K, P extends string> = K extends `${P}${infer R}` ? R : never;
type StepKey = Within<Key, 'aiSteps.'>;
const say = (key: StepKey, params?: Record<string, unknown>) => t(`aiSteps.${key}`, params);
/** "page 3" or "pages 1, 9"; an empty string when the input names no page. */
function pagesOf(input: Input): string {
  if (Number.isSafeInteger(input.page)) return say('pageOne', { pages: input.page });
  const list = pageList(input.pages);
  if (!list) return '';
  return say(list.includes(',') ? 'pageMany' : 'pageOne', { pages: list });
}
/** `step`, with " on page 3" when the input names pages. */
const withPages = (input: Input, step: string) => {
  const pages = pagesOf(input);
  return pages ? say('onPages', { step, pages }) : step;
};
const on = (input: Input, key: StepKey, params?: Record<string, unknown>) =>
  withPages(input, say(key, params));
/** The step with the input's pages, or `whole` when it names none. */
const at = (input: Input, key: StepKey, whole: StepKey) => {
  const pages = pagesOf(input);
  return pages ? say(key, { pages }) : say(whole);
};
const quote = (text: unknown) => {
  const value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return say('quote', { text: value.length > 40 ? `${value.slice(0, 39)}…` : value });
};
/** The quoted phrases of a redaction and how many places: `["“a”, “b”", 3]`. */
export function redactionTargets(input: Input): [string, number] {
  const targets = Array.isArray(input.targets)
    ? (input.targets as Input[])
    : [{ page: input.page, find: input.find }];
  const phrases = [...new Set(targets.map((target) => quote(target?.find)))];
  return [phrases.join(', '), targets.length];
}

/** The pages of an input's `objects` (or `object`, or `areas`) as a `pages` input. */
function objectPages(input: Input): Input {
  const items = [input.object, ...[input.objects, input.areas].flatMap((list) => list ?? [])];
  return { pages: (items as (Input | undefined)[]).map((item) => item?.page) };
}
/** The pages of an area redaction ("pages 1, 2") and how many areas. */
export function redactionAreas(input: Input): [string, number] {
  return [pagesOf(objectPages(input)), Array.isArray(input.areas) ? input.areas.length : 0];
}
const onObjects = (input: Input, key: StepKey) => on(objectPages(input), key);

const named = (input: Input, key: StepKey, any: StepKey) =>
  typeof input.name === 'string' ? say(key, { name: input.name }) : say(any);

const SUMMARIES: Record<string, (input: Input) => string> = {
  guide: () => say('guide'),
  render: (input) => at(input, 'render', 'renderAll'),
  pdf_read_pages: (input) => at(input, 'readPages', 'readAllPages'),
  pdf_read_selection: () => say('readSelection'),
  pdf_pages_list: (input) => at(input, 'pagesList', 'pagesListAll'),
  pdf_text_search: (input) => say('textSearch', { text: quote(input.query) }),
  // the library searches (agent-editors.md, Library pictures and SVG assets in Docs and PDF)
  picture_search: (input) => say('textSearch', { text: quote(input.query) }),
  svg_asset_search: (input) => say('textSearch', { text: quote(input.query) }),
  pdf_metadata_read: () => say('metadataRead'),
  pdf_decorations_list: () => say('decorationsList'),
  pdf_fields_list: (input) => on(input, 'fieldsList'),
  pdf_notes_list: (input) => on(input, 'notesList'),
  pdf_images_list: (input) => on(input, 'imagesList'),
  pdf_bookmarks_list: () => say('bookmarksList'),
  pdf_navigate: (input) => say('navigate', { pages: pagesOf(input) }),
  pdf_pages_rotate: (input) => say('rotate', { pages: pagesOf(input) }),
  pdf_pages_delete: (input) => say('delete', { pages: pagesOf(input) }),
  pdf_pages_insert_blank: (input) =>
    say('insertBlank', { count: input.count, page: input.beforePage }),
  pdf_pages_duplicate: (input) => say('duplicate', { pages: pagesOf(input) }),
  pdf_pages_reorder: () => say('reorder'),
  pdf_pages_reverse: () => say('reverse'),
  pdf_pages_resize: () => say('resize'),
  pdf_pages_crop: (input) => say(input.reset ? 'cropReset' : 'crop', { pages: pagesOf(input) }),
  pdf_pages_nup: () => say('nup'),
  pdf_pages_split_grid: () => say('splitGrid'),
  pdf_pages_extract: (input) => say('extract', { pages: pagesOf(input) }),
  pdf_pages_split: () => say('split'),
  // after = 0 inserts before page 1
  pdf_pages_insert_file: (input) =>
    input.after ? say('insertFile', { page: input.after }) : say('insertFileStart'),
  pdf_metadata_set: () => say('metadataSet'),
  pdf_metadata_remove: () => say('metadataRemove'),
  pdf_watermark_add: (input) => on(input, 'watermark'),
  pdf_header_footer_add: (input) => on(input, 'headerFooter'),
  pdf_decoration_remove: () => say('decorationRemove'),
  pdf_page_numbers_add: (input) => on(input, 'pageNumbers'),
  pdf_bates_add: (input) => on(input, 'bates'),
  pdf_background_add: (input) => on(input, 'background'),
  pdf_text_replace: (input) => on(input, 'textReplace', { text: quote(input.find) }),
  pdf_replace_selection: () => say('replaceSelection'),
  pdf_text_insert: (input) => on(input, 'textInsert'),
  pdf_redact_text: (input) => {
    const [text, count] = redactionTargets(input);
    return count > 1 ? say('redactPlaces', { text, count }) : on(input, 'redact', { text });
  },
  pdf_redact_selection: () => say('redactSelection'),
  pdf_image_opacity: (input) => on(input, 'imageOpacity'),
  pdf_image_cutout: (input) => on(input, 'imageCutout'),
  pdf_image_crop: (input) => on(input, 'imageCrop'),
  pdf_image_insert: (input) => on(input, 'imageInsert'),
  pdf_image_replace: (input) => on(input, 'imageReplace'),
  pdf_fields_set: (input) => named(input, 'fieldFill', 'fieldFillAny'),
  pdf_field_create: (input) => withPages(input, named(input, 'fieldCreate', 'fieldCreateAny')),
  pdf_field_update: (input) => say('fieldUpdate', { name: String(input.name) }),
  pdf_field_delete: (input) => say('fieldDelete', { name: String(input.name) }),
  pdf_fields_reset: () => say('fieldsReset'),
  pdf_fields_flatten: () => say('fieldsFlatten'),
  pdf_notes_add: (input) => on(input, 'noteAdd'),
  pdf_notes_reply: (input) => on(input, 'noteReply'),
  pdf_markup_add: (input) => on(input, 'markup', { text: quote(input.query) }),
  pdf_markup_selection: () => say('markupSelection'),
  pdf_shape_add: (input) => on(input, 'shape'),
  pdf_textbox_add: (input) => on(input, 'textbox'),
  pdf_stamp_add: (input) => on(input, 'stamp', { text: quote(input.text) }),
  pdf_annotation_remove: (input) => on(input, 'annotationRemove'),
  pdf_annotation_update: (input) => on(input, 'annotationUpdate'),
  pdf_link_add: (input) => on(input, 'linkAdd'),
  pdf_objects_list: (input) => on(input, 'objectsList'),
  pdf_objects_delete: (input) => onObjects(input, 'objectsDelete'),
  pdf_object_transform: (input) => onObjects(input, 'objectTransform'),
  pdf_objects_arrange: (input) => onObjects(input, 'objectsArrange'),
  pdf_text_style: (input) => onObjects(input, 'textStyle'),
  pdf_redact_area: (input) => onObjects(input, 'redactArea'),
  pdf_redactions_apply: () => say('redactionsApply'),
  pdf_signature_place: (input) => on(input, 'signature'),
  pdf_bookmarks_set: () => say('bookmarksSet'),
  pdf_accessibility_set: () => say('accessibilitySet'),
  pdf_texts_read: () => say('readAllPages'),
  pdf_texts_write: () => say('textsWrite'),
  pdf_compress: () => say('compress'),
  pdf_ocr: (input) => on(input, 'ocr'),
  pdf_pages_replace: (input) => say('replace', { pages: pagesOf(input) }),
  pdf_links_list: (input) => on(input, 'linksList'),
  pdf_attachments_list: () => say('attachmentsList'),
  pdf_attachment_add: (input) =>
    typeof input.name === 'string'
      ? say('attachmentAddNamed', { text: quote(input.name) })
      : say('attachmentAdd'),
  pdf_attachment_remove: (input) => say('attachmentRemove', { text: quote(input.name) }),
  pdf_extract: (input) =>
    input.what === 'images'
      ? on(input, 'imagesSave')
      : say('attachmentSave', { text: quote(input.name) }),
  pdf_security_read: () => say('securityRead'),
};

/** The summary of a pdf_extract that saved nothing: the dialog was cancelled or there was nothing to save. */
export const pdfUnsavedSummary = (input: Input) =>
  input.what === 'images'
    ? on(input, 'imagesNotSaved')
    : say('attachmentNotSaved', { text: quote(input.name) });

/**
 * A short summary of the call in the interface language, with one-based pages; the tool
 * name when there is none.
 */
export function pdfToolSummary(name: string, input: Input): string {
  return SUMMARIES[name]?.(input) ?? name;
}
