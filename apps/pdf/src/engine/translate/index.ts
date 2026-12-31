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
import { blocksOf, leaderAfter, wordsKept, type Block } from './paragraphs';
import { drawTexts, Words, type ToWrite } from './write';

/** A paragraph that stays in its language. */
export type KeptText = Pick<TranslatableText, 'place' | 'page' | 'text'>;

export interface PdfTexts {
  texts: TranslatableText[];
  /** the paragraphs of the other pages that cannot be translated */
  kept: KeptText[];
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

/** A page number typed on a scan does not make it a page of text, but the title of a cover does. */
const FEW = 30;
const TITLE = 16;

function isUnread({ letters, pictures, page }: Drawing): boolean {
  const read = letters.filter((letter) => letter.text).length;
  if (letters.length - read > read) return true;
  const whole = 0.7 * (page.right - page.left) * (page.top - page.bottom);
  const covers = pictures.some((p) => (p.right - p.left) * (p.top - p.bottom) > whole);
  const title = letters.some(({ text, size, angle }) => text && size > TITLE && !(angle % 90));
  return read <= FEW && covers && !title;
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
  [...ids].map(([id, { text, runs }]) => ({
    id,
    place: 'text',
    page: index + 1,
    text: text!,
    runs,
  }));

const allPages = (doc: PdfDocument) => Array.from({ length: doc.pageCount }, (_, i) => i);

export function readPdfTexts(
  doc: PdfDocument,
  pages: readonly number[] = allPages(doc),
  progress?: () => void,
): PdfTexts {
  const loaded = new Set(doc.loadedPageIndices());
  const found: PdfTexts = { texts: [], kept: [], notRead: [] };
  for (const index of pages) {
    const page = readPage(doc, index);
    found.texts.push(...textsOf(page));
    if (isUnread(page.drawing)) found.notRead.push(index);
    else
      for (const text of page.blocks.map(wordsKept).filter(Boolean))
        found.kept.push({ place: 'text', page: index + 1, text });
    if (!loaded.has(index)) doc.releasePage(index);
    progress?.();
  }
  return found;
}

/** What acceptTexts says, without the name that its op has in the other editors. */
function accept(texts: readonly TranslatableText[], given: Readonly<Record<string, string>>) {
  // few fonts have these spaces, which French and typesetters use
  const plain = (text: unknown) =>
    typeof text === 'string'
      ? text.replace(/\u202f/g, '\xa0').replace(/[\u2000-\u200a\u205f]/g, ' ')
      : text;
  const spaced = Object.entries(given).map(([id, text]) => [id, plain(text)]);
  try {
    return acceptTexts(texts, Object.fromEntries(spaced) as Record<string, string>);
  } catch (error) {
    throw new PdfError('INVALID_ARGUMENT', (error as Error).message.replace(/^writeTexts: /, ''));
  }
}

export interface WrittenTexts {
  bytes: Uint8Array;
  count: number;
  overflow: TranslatableText[];
  /** the given texts that were left as they are: no font has a character, or a form joins them */
  kept: KeptText[];
}

const isNested = ({ drawing }: PageText, { objects }: Block) =>
  [...objects].some((object) => drawing.nested.has(object));

/**
 * The texts in forms that read differently from page to page, as one page has words of its own
 * in the same paragraph: taken out of the form for one page they would be missing on the other.
 */
function joinedApart(pages: Iterable<PageText>): Set<Block> {
  const forms = new Map<string, number>();
  const parts = new Map<string, { blocks: Block[]; texts: Set<string | null> }>();
  for (const { drawing, blocks } of pages) {
    const words = new Map<number, string>();
    for (const { object, text } of drawing.letters) {
      const form = drawing.nested.get(object);
      if (form !== undefined) words.set(form, (words.get(form) ?? '') + text);
    }
    for (const block of blocks)
      for (const object of block.objects) {
        const form = drawing.nested.get(object);
        if (form === undefined) continue;
        const text = words.get(form) ?? '';
        if (!forms.has(text)) forms.set(text, forms.size);
        const key = `${forms.get(text)} ${object - form}`;
        const part = parts.get(key) ?? { blocks: [], texts: new Set() };
        parts.set(key, part);
        part.blocks.push(block);
        part.texts.add(block.text);
      }
  }
  const apart = [...parts.values()].filter(({ texts }) => texts.size > 1);
  return new Set(apart.flatMap(({ blocks }) => blocks));
}

/** The blocks that may have to be drawn anew as they are: beside a translated one, or a leader. */
function redrawn({ blocks }: PageText): Block[] {
  const uses = new Map<number, number>();
  for (const { objects } of blocks)
    for (const object of objects) uses.set(object, (uses.get(object) ?? 0) + 1);
  const leaders = new Set(blocks.map(leaderAfter));
  return blocks.filter(
    ({ objects, lines }) =>
      [...objects].some((object) => uses.get(object)! > 1) ||
      lines.some((line) => leaders.has(line)),
  );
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
  const words = new Words(lang);
  const texts: TranslatableText[] = [];
  // a page is read again when it is written, as those of a long file take too much memory, but
  // for one with a form: the form is written once for all pages, and then its text is gone
  const held = new Map<number, PageText>();
  for (const index of allPages(doc)) {
    const page = readPage(doc, index);
    texts.push(...textsOf(page));
    for (const { runs } of redrawn(page)) words.add(runs);
    if (page.blocks.some((block) => isNested(page, block))) held.set(index, page);
    doc.releasePage(index);
    progress?.();
  }
  const accepted = accept(texts, given);
  for (const { id, runs } of texts) if (accepted.has(id)) words.add(runs, accepted.get(id));

  const apart = joinedApart(held.values());
  const shared = new Map<string, TranslatedPart[]>();
  for (const page of held.values())
    for (const [id, block] of page.ids) {
      const parts = accepted.get(id);
      if (parts && isNested(page, block) && !apart.has(block)) shared.set(block.text!, parts);
    }
  if (shared.size) for (const index of held.keys()) doc.page(index);

  const changed = new Set(texts.filter(({ id }) => accepted.has(id)).map(({ page }) => page! - 1));
  const overflow: TranslatableText[] = [];
  const kept: KeptText[] = [];
  function* pages(): Generator<ToWrite> {
    for (const index of allPages(doc)) {
      progress?.();
      if (!held.has(index) && !changed.has(index)) continue;
      const page = held.get(index) ?? readPage(doc, index);
      const wanted = new Map<Block, TranslatedPart[]>();
      for (const [id, block] of page.ids) {
        const parts = accepted.get(id) ?? (isNested(page, block) && shared.get(block.text!));
        if (parts && !apart.has(block)) wanted.set(block, parts);
      }
      yield {
        page,
        wanted,
        done({ change, overflowing }) {
          for (const text of textsOf(page)) {
            const block = page.ids.get(text.id)!;
            if (overflowing.has(block)) overflow.push(text);
            if (accepted.has(text.id) && !change.get(block))
              kept.push({ place: 'text', page: index + 1, text: text.text });
          }
          if (!shared.size || !held.has(index)) doc.releasePage(index);
        },
      };
    }
  }
  const bytes = await drawTexts(doc, pages(), words, lang);
  return { bytes, count: accepted.size - kept.length, overflow, kept };
}
