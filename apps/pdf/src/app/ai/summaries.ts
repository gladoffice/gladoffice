// SPDX-License-Identifier: Apache-2.0
/**
 * What a PDF tool call did, in a few words, for the dock's tool rows and change list
 * (docs/spec/pdf-agent.md, Context, summaries and confirmations).
 */

type Input = Record<string, unknown>;

/** One-based page numbers as "1, 9", sorted and without repeats; null when absent. */
export function pageList(pages: unknown): string | null {
  if (!Array.isArray(pages)) return null;
  const numbers = [...new Set(pages.filter((page): page is number => Number.isSafeInteger(page)))];
  return numbers.length ? numbers.sort((a, b) => a - b).join(', ') : null;
}
/** "page 3" or "pages 1, 9"; an empty string when the input names no page. */
function pagesOf(input: Input): string {
  if (Number.isSafeInteger(input.page)) return `page ${String(input.page)}`;
  const list = pageList(input.pages);
  if (!list) return '';
  return `${list.includes(',') ? 'pages' : 'page'} ${list}`;
}
const on = (input: Input) => (pagesOf(input) ? ` on ${pagesOf(input)}` : '');
const quote = (text: unknown) => {
  const value = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return `“${value.length > 40 ? `${value.slice(0, 39)}…` : value}”`;
};
/** The quoted phrases of a redaction and how many places: `["“a”, “b”", 3]`. */
export function redactionTargets(input: Input): [string, number] {
  const targets = Array.isArray(input.targets)
    ? (input.targets as Input[])
    : [{ page: input.page, find: input.find }];
  const phrases = [...new Set(targets.map((target) => quote(target?.find)))];
  return [phrases.join(', '), targets.length];
}

const SUMMARIES: Record<string, (input: Input) => string> = {
  pdf_read_pages: (input) => `Read ${pagesOf(input) || 'pages'}`,
  pdf_read_selection: () => 'Read the selected text',
  pdf_pages_list: (input) => `Read the size of ${pagesOf(input) || 'pages'}`,
  pdf_text_search: (input) => `Searched for ${quote(input.query)}`,
  pdf_metadata_read: () => 'Read the document properties',
  pdf_decorations_list: () => 'Read the watermarks, headers and footers',
  pdf_fields_list: (input) => `Read the form fields${on(input)}`,
  pdf_notes_list: (input) => `Read the notes${on(input)}`,
  pdf_images_list: (input) => `Read the pictures${on(input)}`,
  pdf_bookmarks_list: () => 'Read the bookmarks',
  pdf_navigate: (input) => `Went to ${pagesOf(input)}`,
  pdf_pages_rotate: (input) => `Rotated ${pagesOf(input)}`,
  pdf_pages_delete: (input) => `Deleted ${pagesOf(input)}`,
  pdf_pages_insert_blank: (input) =>
    `Inserted ${String(input.count)} blank page${input.count === 1 ? '' : 's'} before page ${String(input.beforePage)}`,
  pdf_pages_duplicate: (input) => `Duplicated ${pagesOf(input)}`,
  pdf_pages_reorder: () => 'Reordered the pages',
  pdf_pages_reverse: () => 'Reversed the page order',
  pdf_pages_resize: () => 'Resized the pages',
  pdf_pages_crop: (input) => `${input.reset ? 'Restored' : 'Cropped'} ${pagesOf(input)}`,
  pdf_pages_nup: () => 'Opened a new PDF with several pages per sheet',
  pdf_pages_split_grid: () => 'Opened a new PDF with the pages cut into cells',
  pdf_pages_extract: (input) => `Copied ${pagesOf(input)} into a new PDF`,
  pdf_pages_split: () => 'Split the PDF into new tabs',
  pdf_pages_insert_file: (input) => `Inserted pages after page ${String(input.after)}`,
  pdf_metadata_set: () => 'Changed the document properties',
  pdf_metadata_remove: () => 'Removed the document properties',
  pdf_watermark_add: (input) => `Added a watermark${on(input)}`,
  pdf_header_footer_add: (input) => `Added a header and footer${on(input)}`,
  pdf_decoration_remove: () => 'Removed a watermark, header or footer',
  pdf_page_numbers_add: (input) => `Added page numbers${on(input)}`,
  pdf_bates_add: (input) => `Added Bates numbers${on(input)}`,
  pdf_background_add: (input) => `Added a background${on(input)}`,
  pdf_text_replace: (input) => `Replaced ${quote(input.find)}${on(input)}`,
  pdf_replace_selection: () => 'Replaced the selected text',
  pdf_text_insert: (input) => `Added text${on(input)}`,
  pdf_redact_text: (input) => {
    const [phrases, places] = redactionTargets(input);
    return places > 1
      ? `Redacted ${phrases} (${places} places)`
      : `Redacted ${phrases}${on(input)}`;
  },
  pdf_redact_selection: () => 'Redacted the selected text',
  pdf_image_opacity: (input) => `Changed a picture’s opacity${on(input)}`,
  pdf_image_cutout: (input) => `Removed a picture’s background${on(input)}`,
  pdf_image_crop: (input) => `Cropped a picture${on(input)}`,
  pdf_image_insert: (input) => `Added a picture${on(input)}`,
  pdf_image_replace: (input) => `Replaced a picture${on(input)}`,
  pdf_fields_set: (input) => `Filled ${typeof input.name === 'string' ? input.name : 'a field'}`,
  pdf_field_create: (input) =>
    `Added ${typeof input.name === 'string' ? `the field ${input.name}` : 'a form field'}${on(input)}`,
  pdf_field_update: (input) => `Changed the field ${String(input.name)}`,
  pdf_field_delete: (input) => `Deleted the field ${String(input.name)}`,
  pdf_fields_reset: () => 'Cleared the form',
  pdf_fields_flatten: () => 'Flattened the form',
  pdf_notes_add: (input) => `Added a note${on(input)}`,
  pdf_notes_reply: (input) => `Replied to a note${on(input)}`,
  pdf_markup_add: (input) => `Marked ${quote(input.query)}${on(input)}`,
  pdf_markup_selection: () => 'Marked the selected text',
  pdf_shape_add: (input) => `Drew a ${String(input.shape)}${on(input)}`,
  pdf_textbox_add: (input) => `Added a text box${on(input)}`,
  pdf_stamp_add: (input) => `Added the stamp ${quote(input.text)}${on(input)}`,
  pdf_annotation_remove: (input) => `Removed an annotation${on(input)}`,
  pdf_signature_place: (input) => `Placed a signature${on(input)}`,
  pdf_bookmarks_set: () => 'Replaced the bookmarks',
  pdf_compress: () => 'Compressed the PDF',
  pdf_ocr: (input) => `Recognized the text${on(input) || ' of the pages'}`,
};

/** A short English summary of the call; the tool name when there is none. */
export function pdfToolSummary(name: string, input: Input): string {
  return SUMMARIES[name]?.(input) ?? name;
}
