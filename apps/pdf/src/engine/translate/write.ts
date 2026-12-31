// SPDX-License-Identifier: Apache-2.0
/**
 * Takes the old text out of the pages with PDFium and appends the new one as a revision of the
 * file: PDFium writes neither shaped text nor the marks that tie text to the structure of a page.
 */
import { isRtlLang } from '@gladoffice/i18n';
import type { TranslatedPart } from '@gladoffice/i18n/translate-texts';
import { PdfError } from '../errors';
import { EmbeddedText, prepareText, type TextFace } from '../fonts/embedded-text';
import { FallbackFontError } from '../fonts/fallback';
import { valuesOf } from '../pdfdoc/accessibility-fix';
import {
  get,
  parseValue,
  resolveValue,
  resourcesOf,
  set,
  valueText,
  type Value,
} from '../pdfdoc/compact';
import { pageObject } from '../pdfdoc/page-labels';
import { boundsOf } from '../pdfium/annot-geometry';
import type { PdfDocument } from '../pdfium/document';
import { writePdfInfo } from '../pdfium/info';
import { readAnnotRect, writeAnnotRect, type Rect } from '../pdfium/links';
import { generateContent } from '../pdfium/objects';
import { countSignatures } from '../pdfium/signatures';
import { deflate, fromLatin1 } from '../text/pdfdoc/bytes';
import { RawPdf } from '../text/pdfdoc/raw';
import { appendRevision, streamObject, type RevisionObject } from '../text/pdfdoc/revision';
import { again, boxOf, fit, type Piece, type Setting } from './fit';
import type { PageText } from './index';
import { drawnObjects } from './letters';
import {
  frameOf,
  isUnnamed,
  leaderAfter,
  sharing,
  type Block,
  type BlockRun,
  type Line,
} from './paragraphs';

/** What is drawn on a page anew: a block with its translation, or without one where it was. */
type Change = Map<Block, TranslatedPart[] | null>;

/** A page and the translations it is to get; `done` is told what became of them. */
export interface ToWrite {
  page: PageText;
  wanted: ReadonlyMap<Block, TranslatedPart[]>;
  done(written: { change: Change; overflowing: ReadonlySet<Block> }): void;
}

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
    family: region
      ? `Noto ${look.face === 'serif' ? 'Serif' : 'Sans'} ${region}`
      : LATIN[look.face],
    bold: look.bold,
  });
}

const asIs = (runs: readonly BlockRun[]): TranslatedPart[] =>
  runs.map(({ text }, run) => ({ run, text }));

/** The words to draw, by the face that draws them. */
export class Words {
  private wanted = new Map<string, { face: TextFace; words: Set<string> }>();
  readonly face: Setting['face'];

  constructor(lang: string) {
    this.face = faceFor(lang);
  }

  /** `runs` are those of a block. */
  add(runs: readonly object[], parts = asIs(runs as BlockRun[])): void {
    for (const { run, text = '' } of parts) {
      const face = this.face(runs[run] as BlockRun);
      const key = `${face.family} ${face.bold}`;
      const entry = this.wanted.get(key) ?? { face, words: new Set() };
      this.wanted.set(key, entry);
      // whole words: which font draws a mark depends on the letter before it
      for (const word of text.normalize().split(/\s+/)) entry.words.add(word);
    }
  }

  /** Loads the fonts; a character that none has keeps its text as it is (changeOf). */
  async prepare(): Promise<void> {
    for (const { face, words } of this.wanted.values())
      await prepareText([...words].join(' '), face).catch((error: unknown) => {
        if (!(error instanceof FallbackFontError && error.reason === 'coverage')) throw error;
      });
  }
}

/**
 * The wanted texts, with what must be drawn anew beside them: the leader after one, and what
 * shares an object with one. A text is left out when a character of these has no font.
 */
function changeOf(
  { blocks, drawing }: PageText,
  wanted: ToWrite['wanted'],
  setting: Setting,
): Change {
  const { fonts, face } = setting;
  const isDrawn = ({ runs }: Block, parts = asIs(runs)) =>
    parts.every(({ run, text = '' }) => fonts.draws(text.normalize(), face(runs[run]!)));
  const able = new Map([...wanted].filter(([block, parts]) => isDrawn(block, parts)));
  const change: Change = new Map();
  for (const block of able.keys()) {
    const line = setting.rtl ? undefined : leaderAfter(block);
    const leader = line && blocks.find(({ lines }) => lines.includes(line));
    // one in a form is on other pages too
    const isOwn = leader && ![...leader.objects].some((object) => drawing.nested.has(object));
    const group = [...sharing(blocks, isOwn ? [block, leader] : [block])];
    if (group.some((each) => !able.has(each) && (isUnnamed(each) || !isDrawn(each)))) continue;
    for (const each of group) change.set(each, able.get(each) ?? null);
  }
  return change;
}

const around = (
  { left, right, bottom, top }: Rect,
  move: (x: number, y: number) => [number, number],
): Rect =>
  boundsOf(
    [move(left, bottom), move(right, bottom), move(left, top), move(right, top)].map(([x, y]) => ({
      x,
      y,
    })),
  );

/** What the text must keep clear of, on the page. */
function obstaclesOf({ blocks, drawing }: PageText): Rect[] {
  const { page } = drawing;
  // the box around a text at a slant is mostly empty
  const texts = blocks
    .filter(({ angle }) => !(angle % 90))
    .map((block) => around(boxOf(block), frameOf(block.angle).out));
  const rules = drawing.rules.map(([x1, y1, x2, y2]) => ({
    left: Math.min(x1, x2),
    right: Math.max(x1, x2),
    bottom: Math.min(y1, y2),
    top: Math.max(y1, y2),
  }));
  const pictures = drawing.pictures.filter(
    (p) => p.right - p.left < 0.9 * (page.right - page.left),
  );
  return [...texts, ...rules, ...pictures, ...drawing.fields];
}

/** The page as the texts of one angle see it: these texts, where they may go, what stands there. */
function viewOf(page: PageText, angle: number, obstacles: readonly Rect[]) {
  const { into } = frameOf(angle);
  const blocks = page.blocks.filter((block) => block.angle === angle);
  const { left, right, bottom } = around(page.drawing.page, into);
  const edges = {
    left: Math.min(...blocks.map((block) => block.left)),
    right: Math.max(...blocks.map((block) => block.right)),
    bottom: Math.min(...blocks.map((block) => boxOf(block).bottom)),
  };
  const area: Rect = {
    left: edges.left,
    right: Math.max(edges.right, right - Math.max(0, edges.left - left)),
    bottom: Math.min(edges.bottom, bottom + 36),
    top: Infinity,
  };
  return { into, blocks, area, taken: obstacles.map((each) => around(each, into)) };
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
  const obstacles = obstaclesOf(page);
  const views = new Map(
    [...new Set([...change.keys()].map(({ angle }) => angle))].map((angle) => [
      angle,
      viewOf(page, angle, obstacles),
    ]),
  );
  // where a leader starts now
  const starts = new Map<Line, number>();
  const pieces: Placement[] = [];
  const overflowing = new Set<Block>();
  const scales = new Map<Block, number>();
  const put = (block: Block, drawn: Piece[]) =>
    pieces.push(...drawn.map((piece) => ({ ...piece, block })));
  for (const [block, parts] of change) {
    if (!parts) continue;
    const { blocks, area, taken } = views.get(block.angle)!;
    const boxes = [boxOf(block)];
    const leader = leaderAfter(block);
    const dots = leader && blocks.find(({ lines }) => lines.includes(leader));
    const cuts = !!dots && change.has(dots);
    if (cuts) boxes.push(boxOf(dots));
    const others = taken.filter(
      (o) =>
        // neither itself, nor what stands behind it, nor the dots it may run over
        !boxes.some(
          ({ left, right, bottom, top }) =>
            o.left < left + 0.01 &&
            o.right > right - 0.01 &&
            o.top > top - 0.01 &&
            o.bottom < bottom + 0.01,
        ),
    );
    if (cuts) {
      const { right } = leader!;
      others.push({ ...boxes[0]!, left: right - 3 * block.size, right });
    }
    const columns = blocks.filter(
      (other) => other.lines.length > 1 && Math.abs(other.left - block.left) < 0.5 * block.size,
    );
    const column = columns.length ? Math.max(...columns.map((other) => other.right)) : Infinity;
    const largest = block.lines.length > 1 ? even.get(sizeOf(block)) : 1;
    const fitted = fit(block, parts, setting, others, area, column, largest);
    scales.set(block, fitted.scale);
    put(block, fitted.pieces);
    if (cuts) starts.set(leader!, fitted.box.right + 0.3 * block.size);
    if (!(block.angle % 90)) {
      const box = around(fitted.box, frameOf(block.angle).out);
      for (const view of views.values()) view.taken.push(around(box, view.into));
    }
    if (fitted.overflows) overflowing.add(block);
  }
  for (const [block, parts] of change) if (!parts) put(block, again(block, setting, starts));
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
  pages: Iterable<ToWrite>,
  words: Words,
  lang: string,
): Promise<Uint8Array> {
  await words.prepare();
  // no name of an earlier translation of the same file
  const prefix = `Glad${Date.now().toString(36)}`;
  const { face } = words;
  const setting: Setting = {
    fonts: new EmbeddedText(undefined, prefix),
    rtl: isRtlLang(lang),
    face,
  };
  const contents: { index: number; content: string; opacities: Set<number> }[] = [];
  for (const { page, wanted, done } of pages) {
    const change = changeOf(page, wanted, setting);
    if (change.size) {
      const { pieces, overflowing } = layOut(page, change, setting);
      const marks = takeOut(doc, page, change);
      moveLinks(doc, page, pieces);
      contents.push({ index: page.index, ...contentOf(pieces, marks) });
      generateContent(doc, page.index);
      done({ change, overflowing });
    } else done({ change, overflowing: new Set() });
    setting.fonts.forgetLines();
  }
  if (contents.length) writePdfInfo(doc, { language: [lang] });

  const raw = await RawPdf.parse(doc.save({ incremental: countSignatures(doc) > 0 }));
  if (!raw) throw new PdfError('UNSUPPORTED', 'Cannot parse the document structure');
  const pdf = valuesOf(raw);
  let next = raw.highestObjectNumber + 1;
  const objects: RevisionObject[] = [];
  const stream = async (content: string) => {
    const raw = fromLatin1(content);
    const packed = await deflate(raw);
    const body = packed
      ? streamObject('<< /Filter /FlateDecode >>', packed)
      : streamObject('<< >>', raw);
    objects.push({ num: next, body });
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
  return bytes;
}
