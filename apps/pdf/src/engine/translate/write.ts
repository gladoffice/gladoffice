// SPDX-License-Identifier: Apache-2.0
/**
 * Takes the old text out of the pages with PDFium and appends the new one as a revision of the
 * file: PDFium writes neither shaped text nor the marks that tie text to the structure of a page.
 */
import { isRtlLang } from '@gladoffice/i18n';
import { PdfError } from '../errors';
import { EmbeddedText, prepareText, type TextFace } from '../fonts/embedded-text';
import { FallbackFontError } from '../fonts/fallback';
import { valuesOf } from '../pdfdoc/accessibility-fix';
import { get, parseValue, resolveValue, resourcesOf, set, valueText, type Value } from '../pdfdoc/compact';
import { pageObject } from '../pdfdoc/page-labels';
import type { PdfDocument } from '../pdfium/document';
import { writePdfInfo } from '../pdfium/info';
import { readAnnotRect, writeAnnotRect, type Rect } from '../pdfium/links';
import { generateContent } from '../pdfium/objects';
import { countSignatures } from '../pdfium/signatures';
import { deflate, fromLatin1 } from '../text/pdfdoc/bytes';
import { RawPdf } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { again, boxOf, fit, type Piece, type Setting } from './fit';
import type { Change, PageText } from './index';
import { drawnObjects } from './letters';
import { frameOf, type Block, type BlockRun } from './paragraphs';

const LATIN = { sans: 'Arial', serif: 'Times New Roman', mono: 'Courier New' };
/** The scripts whose letters look different from one language to the other. */
const EAST_ASIAN: [RegExp, string][] = [
  [/^zh-(?:TW|HK|MO|Hant)/i, 'TC'],
  [/^zh/i, 'SC'],
  [/^ja/i, 'JP'],
];
const SLANT = 0.2;

/** A piece and the block it belongs to. */
type Placement = Piece & { block: Block };

function faceFor(lang: string): (run: BlockRun) => TextFace {
  const region = EAST_ASIAN.find(([test]) => test.test(lang))?.[1];
  return ({ look }) => ({
    family: region ? `Noto ${look.face === 'serif' ? 'Serif' : 'Sans'} ${region}` : LATIN[look.face],
    bold: look.bold,
  });
}

/** Loads what the texts need; a character no font has is drawn as a question mark. */
async function prepareFonts(changes: Iterable<Change>, face: Setting['face']): Promise<void> {
  const wanted = new Map<string, { face: TextFace; text: Set<string> }>();
  for (const change of changes)
    for (const [{ runs }, parts] of change)
      for (const { run, text } of parts ?? runs.map(({ text }, run) => ({ run, text }))) {
        const own = face(runs[run]!);
        const key = `${own.family} ${own.bold}`;
        const entry = wanted.get(key) ?? { face: own, text: new Set() };
        wanted.set(key, entry);
        for (const letter of (text ?? '').normalize()) entry.text.add(letter);
      }
  for (const { face: own, text } of wanted.values())
    await prepareText([...text].join(''), own).catch((error: unknown) => {
      if (!(error instanceof FallbackFontError && error.reason === 'coverage')) throw error;
    });
}

/** What the text must keep clear of, in the frame of the page's upright text. */
function obstaclesOf({ blocks, drawing }: PageText): Rect[] {
  const { page } = drawing;
  const upright = blocks.filter(({ angle }) => !angle).map(boxOf);
  const rules = drawing.rules.map(([x1, y1, x2, y2]) => ({
    left: Math.min(x1, x2),
    right: Math.max(x1, x2),
    bottom: Math.min(y1, y2),
    top: Math.max(y1, y2),
  }));
  const pictures = drawing.pictures.filter((p) => p.right - p.left < 0.9 * (page.right - page.left));
  return [...upright, ...rules, ...pictures];
}

/** Paragraphs of one size stay of one size, but for those that need far less. */
const EVEN = 0.8;
const sizeOf = ({ size }: Block) => size.toFixed(1);

function layOut(page: PageText, change: Change, setting: Setting) {
  const first = place(page, change, setting);
  const even = new Map<string, number>();
  for (const [block, scale] of first.scales)
    if (block.lines.length > 1 && scale >= EVEN && scale < 1)
      even.set(sizeOf(block), Math.min(scale, even.get(sizeOf(block)) ?? 1));
  return even.size ? place(page, change, setting, even) : first;
}

function place(
  page: PageText,
  change: Change,
  setting: Setting,
  even: ReadonlyMap<string, number> = new Map(),
) {
  const { left, right, bottom } = page.drawing.page;
  const upright = page.blocks.filter(({ angle }) => !angle);
  const edges = {
    left: Math.min(...upright.map((block) => block.left)),
    right: Math.max(...upright.map((block) => block.right)),
    bottom: Math.min(...upright.map((block) => boxOf(block).bottom)),
  };
  const area: Rect = {
    left: edges.left,
    right: Math.max(edges.right, right - Math.max(0, edges.left - left)),
    bottom: Math.min(edges.bottom, bottom + 36),
    top: Infinity,
  };
  const taken = obstaclesOf(page);
  const pieces: Placement[] = [];
  const overflowing = new Set<Block>();
  const scales = new Map<Block, number>();
  const put = (block: Block, drawn: Piece[]) =>
    pieces.push(...drawn.map((piece) => ({ ...piece, block })));
  for (const [block, parts] of change) {
    if (!parts) {
      put(block, again(block, setting));
      continue;
    }
    const own = boxOf(block);
    const others = taken.filter(
      (o) =>
        // neither itself nor what stands behind it
        !(o.left <= own.left && o.right >= own.right && o.top >= own.top && o.bottom <= own.bottom),
    );
    const columns = upright.filter(
      (other) =>
        other.lines.length > 1 && Math.abs(other.left - block.left) < 0.5 * block.size,
    );
    const column = columns.length ? Math.max(...columns.map((other) => other.right)) : Infinity;
    const largest = block.lines.length > 1 ? even.get(sizeOf(block)) : 1;
    const fitted = fit(block, parts, setting, others, area, column, largest);
    scales.set(block, fitted.scale);
    put(block, fitted.pieces);
    if (!block.angle) taken.push(fitted.box);
    if (fitted.overflows) overflowing.add(block);
  }
  return { pieces, overflowing, scales };
}

/** The box around text on the page. */
function pageBox(pieces: readonly Placement[]): Rect {
  const corners = pieces.flatMap(({ u, v, width, size, block }) => {
    const { out } = frameOf(block.angle);
    const [low, high] = [v - 0.25 * size, v + 0.9 * size];
    return [out(u, low), out(u, high), out(u + width, low), out(u + width, high)];
  });
  const [xs, ys] = [corners.map(([x]) => x), corners.map(([, y]) => y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    bottom: Math.min(...ys),
    top: Math.max(...ys),
  };
}

/** Moves the boxes of links to where their words stand: one for each line, as far as they go. */
function moveLinks(doc: PdfDocument, page: PageText, pieces: readonly Placement[]): void {
  const byLinks = new Map<string, Map<string, Placement[]>>();
  for (const piece of pieces) {
    const { links } = piece.run;
    // a link that also covers other text stays over all of it
    const own = links.every((link) =>
      page.drawing.letters.every(
        (letter) => letter.link !== link || piece.block.objects.has(letter.object),
      ),
    );
    if (!links.length || !own) continue;
    const lines = byLinks.get(links.join()) ?? new Map<string, Placement[]>();
    byLinks.set(links.join(), lines);
    const line = `${page.blocks.indexOf(piece.block)} ${piece.v.toFixed(1)}`;
    lines.set(line, [...(lines.get(line) ?? []), piece]);
  }
  const { m } = doc;
  for (const [links, lines] of byLinks) {
    const annotations = links.split(',').map(Number);
    const all = [...lines.values()];
    annotations.forEach((link, i) => {
      const last = i === annotations.length - 1;
      const over = last && all.length > i ? all.slice(i).flat() : (all[i] ?? all.at(-1)!);
      const annot = m.FPDFPage_GetAnnot(doc.page(page.index), page.links[link]!.index);
      const before = readAnnotRect(doc, annot);
      if (!writeAnnotRect(doc, annot, pageBox(over))) writeAnnotRect(doc, annot, before);
      m.FPDFPage_CloseAnnot(annot);
    });
  }
}

const number = (value: number) => String(Math.round(value * 1000) / 1000);

/** The operators that draw the pieces; `marks`: the marked content each object was in. */
function contentOf(pieces: readonly Placement[], marks: ReadonlyMap<number, number>) {
  const opacities = new Set<number>();
  let content = '';
  let open: number | undefined;
  const mark = (id: number | undefined) => {
    if (id === open) return;
    if (open !== undefined) content += 'EMC\n';
    if (id !== undefined) content += `/Span <</MCID ${id}>> BDC\n`;
    open = id;
  };
  for (const { run, u, v, size, width, stretch, show, block } of pieces) {
    const { cos, sin, out } = frameOf(block.angle);
    const [x, y] = out(u, v);
    const [r, g, b, opacity] = run.look.color;
    const color = [r, g, b].map((part) => number(part / 255)).join(' ');
    if (opacity < 255) opacities.add(opacity);
    const lean = run.look.italic ? SLANT : 0;
    const at = [cos * stretch, sin * stretch, cos * lean - sin, sin * lean + cos].map(number);
    const id = marks.get(run.object);
    mark(id !== undefined && id >= 0 ? id : undefined);
    content += `q ${opacity < 255 ? `/GladOpacity${opacity} gs ` : ''}${color} rg BT ${at.join(' ')} ${number(x)} ${number(y)} Tm ${show(number(size))} ET`;
    if (run.underline)
      content += ` ${number(cos)} ${number(sin)} ${number(-sin)} ${number(cos)} ${number(x)} ${number(y)} cm 0 ${number(-0.14 * size)} ${number(width)} ${number(0.05 * size)} re f`;
    content += ' Q\n';
  }
  mark(undefined);
  return { content, opacities };
}

/** Removes the objects of the blocks, and tells which marked content each object was in. */
function takeOut(doc: PdfDocument, { index }: PageText, change: Change): Map<number, number> {
  const { m } = doc;
  const page = doc.page(index);
  const drawn = drawnObjects(doc, page);
  const marks = new Map<number, number>();
  for (const { objects } of change.keys())
    for (const at of objects) {
      if (marks.has(at)) continue;
      const { object, form } = drawn[at]!;
      marks.set(at, form ? -1 : m.FPDFPageObj_GetMarkedContentID(object));
      const removed = form
        ? m.FPDFFormObj_RemoveObject(form, object)
        : m.FPDFPage_RemoveObject(page, object);
      if (!removed) throw new PdfError('INTERNAL', `Cannot replace the text of page ${index + 1}`);
      m.FPDFPageObj_Destroy(object);
    }
  return marks;
}

type Dict = Extract<Value, { kind: 'dict' }>;
const own = (value: Value | undefined): Dict => ({
  kind: 'dict',
  pairs: value?.kind === 'dict' ? [...value.pairs] : [],
});
const atom = (raw: string): Value => ({ kind: 'atom', raw });
const ref = (num: number): Value => ({ kind: 'ref', num, gen: 0 });

export async function drawTexts(
  doc: PdfDocument,
  changes: ReadonlyMap<PageText, Change>,
  lang: string,
  progress?: () => void,
): Promise<{ bytes: Uint8Array; overflowing: Set<Block> }> {
  const face = faceFor(lang);
  await prepareFonts(changes.values(), face);
  // no name of an earlier translation of the same file
  const prefix = `Glad${Date.now().toString(36)}`;
  const setting: Setting = { fonts: new EmbeddedText(undefined, prefix), rtl: isRtlLang(lang), face };
  const overflowing = new Set<Block>();

  // a form is written once for all its pages: they are read before the first one is written
  const nested = [...changes].filter(([{ drawing }, change]) =>
    [...change.keys()].some(({ objects }) => [...objects].some((at) => drawing.nested.has(at))),
  );
  for (const [{ index }] of nested) doc.page(index);
  const contents: { index: number; content: string; opacities: Set<number> }[] = [];
  for (const [page, change] of changes) {
    const laid = layOut(page, change, setting);
    for (const block of laid.overflowing) overflowing.add(block);
    const marks = takeOut(doc, page, change);
    moveLinks(doc, page, laid.pieces);
    contents.push({ index: page.index, ...contentOf(laid.pieces, marks) });
    generateContent(doc, page.index);
    if (!nested.length) doc.releasePage(page.index);
    progress?.();
  }
  writePdfInfo(doc, { language: [lang] });

  const raw = await RawPdf.parse(doc.save({ incremental: countSignatures(doc) > 0 }));
  if (!raw) throw new PdfError('UNSUPPORTED', 'Cannot parse the document structure');
  const pdf = valuesOf(raw);
  let next = raw.highestObjectNumber + 1;
  const objects: RevisionObject[] = [];
  const stream = async (content: string) => {
    const packed = await deflate(fromLatin1(content));
    objects.push({ num: next, body: streamObject('<< /Filter /FlateDecode >>', packed) });
    return ref(next++);
  };
  const before = await stream('q\n');
  const fonts = own(parseValue(`<<${await setting.fonts.fonts(() => next++, objects)}>>`));
  for (const { index, content, opacities } of contents) {
    const num = pageObject(doc, index);
    const page = pdf.object(num).value;
    const held = get(page, 'Contents');
    const list = resolveValue(pdf, held);
    const old = list?.kind === 'array' ? list.items : held ? [held] : [];
    set(page, 'Contents', {
      kind: 'array',
      items: [before, ...old, await stream(`Q\n${content}`)],
    });
    const resources = own(resolveValue(pdf, resourcesOf(pdf, page)));
    const pageFonts = own(resolveValue(pdf, get(resources, 'Font')));
    pageFonts.pairs.push(...fonts.pairs.filter(({ key }) => content.includes(`${key} `)));
    set(resources, 'Font', pageFonts);
    if (opacities.size) {
      const states = own(resolveValue(pdf, get(resources, 'ExtGState')));
      for (const opacity of opacities)
        set(states, `GladOpacity${opacity}`, {
          kind: 'dict',
          pairs: [{ key: '/ca', value: atom(number(opacity / 255)) }],
        });
      set(resources, 'ExtGState', states);
    }
    set(page, 'Resources', resources);
    objects.push({ num, body: fromLatin1(valueText(page)!) });
  }
  const bytes = appendRevision(raw, objects);
  if (!bytes) throw new PdfError('UNSUPPORTED', 'The structure of this PDF cannot be added to');
  return { bytes, overflowing };
}
