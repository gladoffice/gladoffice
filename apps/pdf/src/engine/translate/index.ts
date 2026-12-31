// SPDX-License-Identifier: Apache-2.0
/**
 * The texts of a PDF and their translation (docs/spec/translate-document.md, PDFs), for the
 * dialog, the assistant, the command line and MCP.
 */
import {
  acceptTexts,
  type TranslatableText,
  type TranslatedPart,
} from '@gladoffice/i18n/translate-texts';
import type { PdfDocument } from '../pdfium/document';
import { readLinks, type PageLink } from '../pdfium/links';
import { isEncrypted } from '../pdfium/security';
import { PdfError } from '../errors';
import { readDrawing, type Drawing } from './letters';
import { blocksOf, sharing, type Block } from './paragraphs';
import { drawTexts } from './write';

export interface PdfTexts {
  texts: TranslatableText[];
  /** Zero-based: pages with a picture of text, or whose fonts do not say what they draw. */
  notRead: number[];
}

export interface PageText {
  index: number;
  drawing: Drawing;
  links: PageLink[];
  blocks: Block[];
  /** by block; none for one that stays */
  ids: Map<string, Block>;
}

/** What is drawn on a page anew: a block with its translation, or without one where it was. */
export type Change = Map<Block, TranslatedPart[] | null>;

/** A page number typed on a scan does not make it a page of text. */
const FEW = 30;

function isUnread({ letters, pictures, page }: Drawing): boolean {
  const read = letters.filter((letter) => letter.text).length;
  if (letters.length - read > read) return true;
  const whole = 0.7 * (page.right - page.left) * (page.top - page.bottom);
  const covers = pictures.some((p) => (p.right - p.left) * (p.top - p.bottom) > whole);
  return read <= FEW && covers;
}

function readPage(doc: PdfDocument, index: number): PageText {
  const drawing = readDrawing(doc, index);
  const links = readLinks(doc, index);
  const targets = links.map(
    (link) => link.uri ?? (link.pageIndex === undefined ? `#${link.index}` : `p${link.pageIndex}`),
  );
  const blocks = blocksOf(drawing, targets);
  const offered = blocks.filter(({ text }) => text !== null);
  return {
    index,
    drawing,
    links,
    blocks,
    ids: new Map(offered.map((block, i) => [`p${index + 1}.${i + 1}`, block])),
  };
}

const textsOf = ({ index, ids }: PageText): TranslatableText[] =>
  [...ids].map(([id, { text, runs }]) => ({ id, place: 'text', page: index + 1, text: text!, runs }));

const allPages = (doc: PdfDocument) => Array.from({ length: doc.pageCount }, (_, i) => i);

export function readPdfTexts(
  doc: PdfDocument,
  pages: readonly number[] = allPages(doc),
  progress?: () => void,
): PdfTexts {
  const loaded = new Set(doc.loadedPageIndices());
  const found: PdfTexts = { texts: [], notRead: [] };
  for (const index of pages) {
    const page = readPage(doc, index);
    found.texts.push(...textsOf(page));
    if (isUnread(page.drawing)) found.notRead.push(index);
    if (!loaded.has(index)) doc.releasePage(index);
    progress?.();
  }
  return found;
}

/** What acceptTexts says, without the name that its op has in the other editors. */
function accept(...args: Parameters<typeof acceptTexts>) {
  try {
    return acceptTexts(...args);
  } catch (error) {
    throw new PdfError('INVALID_ARGUMENT', (error as Error).message.replace(/^writeTexts: /, ''));
  }
}

export interface WrittenTexts {
  bytes: Uint8Array;
  count: number;
  overflow: TranslatableText[];
}

/**
 * The PDF with the texts `given` by id in place of its own, in the language `lang`, and the texts
 * that have not enough room. `doc` is changed on the way: open the bytes again.
 */
export async function writePdfTexts(
  doc: PdfDocument,
  given: Readonly<Record<string, string>>,
  lang: string,
  progress?: () => void,
): Promise<WrittenTexts> {
  if (isEncrypted(doc))
    throw new PdfError(
      'UNSUPPORTED',
      'The text of a protected PDF cannot be replaced: its password must be removed first',
    );
  const pages = allPages(doc).map((index) => {
    const page = readPage(doc, index);
    doc.releasePage(index);
    progress?.();
    return page;
  });
  const texts = pages.flatMap(textsOf);
  const accepted = accept(texts, given);
  const isNested = ({ drawing }: PageText, block: Block) =>
    [...block.objects].some((object) => drawing.nested.has(object));
  // a form is one drawing for all the pages that show it, so its text changes on all of them
  const shared = new Map<string, TranslatedPart[]>();
  for (const page of pages)
    for (const [id, block] of page.ids) {
      const parts = accepted.get(id);
      if (parts && isNested(page, block)) shared.set(block.text!, parts);
    }
  const changes = new Map<PageText, Change>();
  for (const page of pages) {
    const change: Change = new Map();
    for (const [id, block] of page.ids) {
      const parts =
        accepted.get(id) ?? (isNested(page, block) ? shared.get(block.text!) : undefined);
      if (parts) change.set(block, parts);
    }
    for (const block of sharing(page.blocks, [...change.keys()]))
      if (!change.has(block)) change.set(block, null);
    if (change.size) changes.set(page, change);
  }
  const { bytes, overflowing } = await drawTexts(doc, changes, lang, progress);
  return {
    bytes,
    count: accepted.size,
    overflow: pages.flatMap((page) =>
      textsOf(page).filter(({ id }) => overflowing.has(page.ids.get(id)!)),
    ),
  };
}
