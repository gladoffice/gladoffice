// SPDX-License-Identifier: Apache-2.0
// docs/spec/document-accessibility.md, Part C: text typed into a tagged PDF is in its structure.
import './helpers/pdfium';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument, PDFName, type PDFObject, type PDFRef } from 'pdf-lib';
import { expect, it, vi } from 'vitest';
import {
  get,
  pageNumbers,
  readCanonicalPdf,
  rewriteCanonicalPdf,
  type EditablePdf,
} from '@/engine/pdfdoc/compact';
import { withoutDeleted } from '@/engine/pdfdoc/scrub';
import { itemsOf, markedContents } from '@/engine/pdfdoc/structure';
import { PdfDocument } from '@/engine/pdfium/document';
import { readUtf16 } from '@/engine/pdfium/memory';
import { duplicatePages, importFilePages } from '@/engine/pdfium/pages';
import { withTextPage } from '@/engine/pdfium/text';
import { createSelfSignedId, signDocument, verifySignatures } from '@/engine/sign';
import { DeleteObjectCommand } from '@/engine/text/commands/DeleteObjectCommand';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
import { decodeFormContent } from '@/engine/text/pdfdoc/formContent';
import { asRead } from '@/engine/text/pdfium/textOrder';
import { openForEditing, readPage, serialize, type EditSession } from '@/engine/text/session';
import { encryptFixture } from './helpers/fixtures';

vi.mock('@/engine/pdfdoc/compact', async (original) => {
  const compact = await original<typeof import('@/engine/pdfdoc/compact')>();
  return { ...compact, rewriteCanonicalPdf: vi.fn(compact.rewriteCanonicalPdf) };
});

const name = (key: string) => PDFName.of(key);

/**
 * Page 1: a heading (0), a paragraph (1), the label "Name:" (2), a table of one cell (3), a footer that is an
 * artifact, and a last paragraph (4) in the right-hand column. Page 2 is blank, page 3 has one paragraph (0).
 */
async function report({ rotate = 0 } = {}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const { context } = pdf;
  const font = await pdf.embedFont('Helvetica');
  const pages = [0, 1, 2].map(() => pdf.addPage([400, 400]));
  const line = (role: string, id: number, x: number, y: number, text: string) =>
    `/${role} <</MCID ${id}>> BDC BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET EMC`;
  const draw = (index: number, lines: string[]) => {
    const { node } = pages[index]!;
    node.setFontDictionary(name('F1'), font.ref);
    node.set(name('Contents'), context.register(context.flateStream(lines.join('\n'))));
  };
  draw(0, [
    line('H1', 0, 20, 360, 'Title'),
    line('P', 1, 20, 320, 'The quick fox'),
    line('P', 2, 20, 240, 'Name:'),
    line('TD', 3, 20, 160, 'Cell'),
    '/Artifact BMC BT /F1 12 Tf 1 0 0 1 20 20 Tm (Footer) Tj ET EMC',
    line('P', 4, 250, 320, 'Right'),
  ]);
  draw(2, [line('P', 0, 20, 360, 'Last')]);
  pages[0]!.node.set(name('Rotate'), context.obj(rotate));

  const [root, document] = [context.nextRef(), context.nextRef()];
  const element = (role: string, parent: PDFRef, page: number | null, k: unknown) => {
    const dict = context.obj({ Type: 'StructElem', S: role, P: parent, K: k as PDFObject });
    if (page !== null) dict.set(name('Pg'), pages[page]!.ref);
    return context.register(dict);
  };
  const [table, row] = [context.nextRef(), context.nextRef()];
  const cell = element('TD', row, 0, 3);
  context.assign(row, context.obj({ S: 'TR', P: table, K: cell }));
  context.assign(table, context.obj({ S: 'Table', P: document, K: [row] }));
  const [heading, quick, label, right] = [
    element('H1', document, 0, 0),
    element('P', document, 0, [1]),
    element('P', document, 0, 2),
    element('P', document, 0, 4),
  ];
  const last = element('P', document, 2, 0);
  context.assign(
    document,
    context.obj({ S: 'Report', P: root, K: [heading, quick, label, table, right, last] }),
  );
  pages[0]!.node.set(name('StructParents'), context.obj(0));
  pages[2]!.node.set(name('StructParents'), context.obj(1));
  context.assign(
    root,
    context.obj({
      Type: 'StructTreeRoot',
      K: document,
      RoleMap: { Report: 'Document' },
      ParentTree: { Nums: [0, [heading, quick, label, cell, right], 1, [last]] },
    }),
  );
  pdf.catalog.set(name('StructTreeRoot'), root);
  pdf.catalog.set(name('MarkInfo'), context.obj({ Marked: true }));
  return pdf.save();
}

/** One page with a paragraph for each marked content; the font F2 has Hebrew letters for a and b. */
async function paragraphs(contents: string[]): Promise<Uint8Array> {
  const pdf = await PDFDocument.create({ updateMetadata: false });
  const { context } = pdf;
  const { node, ref } = pdf.addPage([400, 400]);
  const helvetica = { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica' };
  const toUnicode = context.register(
    context.stream(
      '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /H def /CMapType 2 def ' +
        '1 begincodespacerange <00> <ff> endcodespacerange ' +
        '2 beginbfchar <61> <05d0> <62> <05d1> endbfchar endcmap end end',
    ),
  );
  const font = (more: object) => context.register(context.obj({ ...helvetica, ...more }));
  node.setFontDictionary(name('F1'), font({}));
  node.setFontDictionary(name('F2'), font({ ToUnicode: toUnicode }));
  node.set(name('Contents'), context.register(context.stream(contents.join('\n'))));
  node.set(name('StructParents'), context.obj(0));
  const [root, document] = [context.nextRef(), context.nextRef()];
  const elements = contents.map((_, id) =>
    context.register(context.obj({ Type: 'StructElem', S: 'P', P: document, Pg: ref, K: id })),
  );
  context.assign(document, context.obj({ S: 'Document', P: root, K: elements }));
  context.assign(
    root,
    context.obj({ Type: 'StructTreeRoot', K: document, ParentTree: { Nums: [0, elements] } }),
  );
  pdf.catalog.set(name('StructTreeRoot'), root);
  pdf.catalog.set(name('MarkInfo'), context.obj({ Marked: true }));
  return pdf.save();
}
const show = (x: number, y: number, text: string, font = 'F1') =>
  `BT /${font} 12 Tf 1 0 0 1 ${x} ${y} Tm (${text}) Tj ET`;

/** The numbered marked contents that the first page draws. */
function marksOf(bytes: Uint8Array) {
  const { trailer, numbers, object } = readCanonicalPdf(bytes);
  const pdf = { trailer, numbers, object };
  const page = object([...pageNumbers(pdf)][0]!).value;
  return itemsOf(get(page, 'Contents')).flatMap((part) =>
    part.kind === 'ref' ? markedContents(pdf, page, decodeFormContent(pdf, object(part.num))) : [],
  );
}

/** The elements of a page with the text of their contents, as PDFium reads them. */
async function read(bytes: Uint8Array, index = 0, password?: string): Promise<string[]> {
  const doc = await PdfDocument.open(bytes, password);
  const { m } = doc;
  try {
    const page = doc.page(index);
    const texts = new Map<number, string>();
    withTextPage(doc, index, (textPage) => {
      for (let i = 0; i < m.FPDFPage_CountObjects(page); i++) {
        const object = m.FPDFPage_GetObject(page, i);
        const id = m.FPDFPageObj_GetMarkedContentID(object);
        if (id < 0) continue;
        const text = readUtf16(m, (buffer, size) =>
          m.FPDFTextObj_GetText(object, textPage, buffer, size),
        );
        texts.set(id, (texts.get(id) ?? '') + text);
      }
    });
    const out: string[] = [];
    const visit = (element: number) => {
      const role = readUtf16(m, (buffer, size) =>
        m.FPDF_StructElement_GetType(element, buffer, size),
      );
      let text = '';
      for (let i = 0; i < m.FPDF_StructElement_CountChildren(element); i++) {
        const id = m.FPDF_StructElement_GetChildMarkedContentID(element, i);
        if (id >= 0) text += texts.get(id) ?? '';
      }
      if (text.trim()) out.push(`${role} ${text.replace(/\s+/g, ' ').trim()}`);
      for (let i = 0; i < m.FPDF_StructElement_CountChildren(element); i++) {
        const kid = m.FPDF_StructElement_GetChildAtIndex(element, i);
        if (kid) visit(kid);
      }
    };
    const tree = m.FPDF_StructTree_GetForPage(page);
    for (let i = 0; i < m.FPDF_StructTree_CountChildren(tree); i++)
      visit(m.FPDF_StructTree_GetChildAtIndex(tree, i));
    m.FPDF_StructTree_Close(tree);
    return out;
  } finally {
    doc.dispose();
  }
}

async function editing<T>(
  bytes: Uint8Array,
  work: (session: EditSession) => Promise<T>,
  password?: string,
): Promise<T> {
  const session = await openForEditing(bytes, password);
  try {
    for (let i = 0; i < session.doc.pageCount; i++) readPage(session.store, i);
    return await work(session);
  } finally {
    session.doc.dispose();
    session.pdf.dispose();
  }
}
function type({ store }: EditSession, text: string, x: number, y: number, pageIndex = 0): string {
  const command = new InsertTextCommand({ pageIndex, x, y, text });
  store.dispatch(command);
  return command.insertedRunId!;
}
const runOf = ({ doc }: EditSession, text: string, page = 0) =>
  doc.page(page).runs.find((run) => run.text.startsWith(text))!.id;
const change = (session: EditSession, from: string, nextText: string) =>
  session.store.dispatch(
    new EditTextCommand({ pageIndex: 0, runId: runOf(session, from), nextText }),
  );

const PAGE = ['H1 Title', 'P The quick fox', 'P Name:', 'TD Cell', 'P Right'];

it('text typed into a tagged page is a paragraph, read where it stands', async () => {
  const out = await editing(await report(), async (session) => {
    type(session, 'Ada', 70, 240);
    type(session, 'Second', 20, 270);
    type(session, 'First', 20, 290);
    type(session, 'Below the table', 20, 120);
    type(session, 'Right below', 250, 300);
    type(session, 'Top', 20, 385);
    return serialize(session.doc);
  });
  expect(await read(out)).toEqual([
    'P Top',
    'H1 Title',
    'P The quick fox',
    'P First',
    'P Second',
    'P Name:',
    'P Ada',
    'TD Cell',
    'P Below the table',
    'P Right',
    'P Right below',
  ]);
  expect(await read(out, 2)).toEqual(['P Last']);
});

it('an edited text keeps its element, in reading order', async () => {
  const out = await editing(await report(), async (session) => {
    change(session, 'Title', 'New name');
    change(session, 'The quick', 'The quick brown fox jumps');
    return serialize(session.doc);
  });
  expect(await read(out)).toEqual(['H1 New name', 'P The quick brown fox jumps', ...PAGE.slice(2)]);
});

it('the tags of a text and what was deleted are written in one rewrite of the file', async () => {
  await editing(await report(), async (session) => {
    change(session, 'The quick', 'The quick brown fox');
    vi.mocked(rewriteCanonicalPdf).mockClear();
    const out = await serialize(session.doc);
    expect(rewriteCanonicalPdf).toHaveBeenCalledTimes(1);
    expect(await read(out)).toEqual(['H1 Title', 'P The quick brown fox', ...PAGE.slice(2)]);
  });
});

it('tags that cannot be written leave the save as it is without them', async () => {
  const plain = await (await PDFDocument.load(await report())).save({ useObjectStreams: false });
  const bytes = await editing(plain, ({ doc }) => serialize(doc));
  const clean = (tag?: (pdf: EditablePdf) => void) =>
    withoutDeleted(
      bytes,
      { pages: new Set(), info: new Set(), deleted: true },
      () => readCanonicalPdf(bytes),
      null,
      false,
      tag,
    );
  const halfway = vi.fn((pdf: EditablePdf) => {
    pdf.trailer = { kind: 'dict', pairs: [] };
    throw new Error('no tags');
  });
  expect(clean(halfway)).toEqual(clean());
  expect(halfway).toHaveBeenCalledTimes(1);
});

it('an edited line of a list stays in its own item', async () => {
  const list = await paragraphs([
    `/P <</MCID 0>> BDC ${show(20, 320, 'First item of the list')} EMC`,
    `/P <</MCID 1>> BDC ${show(20, 306, 'Second item of the list')} EMC`,
  ]);
  for (const line of ['A second item of the list', 'Other words']) {
    const out = await editing(list, async (session) => {
      const run = session.doc.page(0).runs[0]!;
      expect(run.text.split('\n')).toHaveLength(2);
      const nextText = `${run.text.split('\n')[0]}\n${line}`;
      session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
      return serialize(session.doc);
    });
    expect(await read(out)).toEqual(['P First item of the list', `P ${line}`]);
  }
});

it('a Hebrew line is read from its right, with a new word in its place', async () => {
  const [alef, bet] = ['\u05d0'.repeat(4), '\u05d1'.repeat(4)];
  const texts = [bet, ' ', 'n', 'e', 'w', ' ', 'word', ' ', alef];
  expect(asRead(texts, texts).join('')).toBe(`${alef} new word ${bet}`);
  const english = ['A line with ', alef, ' in it'];
  expect(asRead(english, english)).toEqual(english);

  // the first word stands on the right
  const line = `/P <</MCID 0>> BDC ${show(92, 320, 'aaaa', 'F2')} ${show(60, 320, 'bbbb', 'F2')} EMC`;
  const out = await editing(await paragraphs([line]), async (session) => {
    const run = session.doc.page(0).runs[0]!;
    expect(run.text.replace(/\s/g, '')).toBe(bet + alef);
    const nextText = `${bet} new ${alef}`;
    session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: run.id, nextText }));
    return serialize(session.doc);
  });
  expect((await read(out)).join('').replace(/\s/g, '')).toBe(`P${alef}new${bet}`);
});

it('text typed between the lines of one marked content leaves each number once, without the text of the whole', async () => {
  const lines = `${show(20, 320, 'Upper')} ${show(20, 280, 'Lower')}`;
  const page = await paragraphs([`/P <</MCID 0 /ActualText (Upper Lower)>> BDC ${lines} EMC`]);
  const out = await editing(page, async (session) => {
    type(session, 'Between', 20, 300);
    return serialize(session.doc);
  });
  const marks = marksOf(out);
  expect(new Set(marks.map(({ id }) => id)).size).toBe(marks.length);
  expect(marks).toHaveLength(3);
  expect(marks.filter(({ properties }) => get(properties, 'ActualText'))).toEqual([]);
  expect(await read(out)).toEqual(['P UpperLower', 'P Between']);
});

it('a duplicated or added page does not write into the elements of the page it came from', async () => {
  const source = await report();
  for (const [at, copy] of [
    [1, (doc: PdfDocument) => duplicatePages(doc, [0])],
    [3, (doc: PdfDocument) => importFilePages(doc, source, 3, [0])],
  ] as const) {
    const doc = await PdfDocument.open(source);
    await copy(doc);
    const copied = doc.save();
    doc.dispose();
    const out = await editing(copied, async (session) => {
      const runId = runOf(session, 'The quick', at);
      session.store.dispatch(
        new EditTextCommand({ pageIndex: at, runId, nextText: 'The quick brown fox' }),
      );
      type(session, 'Typed', 20, 290, at);
      return serialize(session.doc);
    });
    expect(await read(out)).toEqual(PAGE);
    expect(await read(out, at)).toEqual(['P Typed']);
  }
});

it('a word typed between the texts of one marked content is read there, and each text once', async () => {
  const fixture = readFileSync(new URL('../fixtures/libreoffice-hindi.pdf', import.meta.url));
  const spoken = (lines: string[]) => lines.join('').replace(/\s/g, '');
  const before = spoken(await read(new Uint8Array(fixture)));
  await editing(new Uint8Array(fixture), async (session) => {
    const { runs } = session.doc.page(0);
    const nextText = runs[0]!.text.replace(' ', ' new ').replace(' और ', ' और two ');
    session.store.dispatch(new EditTextCommand({ pageIndex: 0, runId: runs[0]!.id, nextText }));
    for (let save = 0; save < 2; save++) {
      const out = await serialize(session.doc);
      const text = spoken(await read(out));
      expect(text.indexOf('new')).toBeGreaterThan(0);
      expect(text.indexOf('two')).toBeGreaterThan(text.indexOf('new'));
      expect(text.replace('new', '').replace('two', '')).toBe(before);
      const ids = marksOf(out).map(({ id }) => id);
      expect(ids.length).toBeGreaterThan(5);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});

it('moved, undone and deleted text leaves no tag behind, in the next save too', async () => {
  await editing(await report(), async (session) => {
    const typed = type(session, 'Typed', 20, 290);
    const gone = type(session, 'Gone', 20, 270);
    expect(await read(await serialize(session.doc))).toEqual([
      ...PAGE.slice(0, 2),
      'P Typed',
      'P Gone',
      ...PAGE.slice(2),
    ]);
    session.store.dispatch(new DeleteObjectCommand({ pageIndex: 0, runId: gone }));
    session.store.dispatch(new MoveTextRunCommand({ pageIndex: 0, runId: typed, dx: 0, dy: -170 }));
    const moved = await serialize(session.doc);
    expect(await read(moved)).toEqual([...PAGE.slice(0, 4), 'P Typed', 'P Right']);
    change(session, 'Name', 'Name: x');
    while (session.store.history.canUndo) session.store.undo();
    expect(await read(await serialize(session.doc))).toEqual(PAGE);
  });
});

it('text typed before the texts are grouped anew keeps its tag', async () => {
  const out = await editing(await report(), async (session) => {
    type(session, 'Typed', 20, 290);
    change(session, 'Title', 'New name');
    session.store.setGroupingMode('line');
    return serialize(session.doc);
  });
  expect(await read(out)).toEqual(['H1 New name', PAGE[1], 'P Typed', ...PAGE.slice(2)]);
});

it('text on a page without tags is read between the pages around it', async () => {
  const out = await editing(await report(), async (session) => {
    type(session, 'Middle', 20, 300, 1);
    return serialize(session.doc);
  });
  expect(await read(out, 1)).toEqual(['P Middle']);
  expect(await read(out)).toEqual(PAGE);
  const pdf = await PDFDocument.load(out);
  const tree = pdf.catalog.lookup(name('StructTreeRoot')) as unknown as {
    lookup(key: PDFName): { lookup(key: PDFName): { size(): number; lookup(i: number): never } };
  };
  const kids = tree.lookup(name('K')).lookup(name('K'));
  const pages = Array.from({ length: kids.size() }, (_, i) =>
    (kids.lookup(i) as { get(key: PDFName): unknown }).get(name('Pg')),
  );
  expect(pages.at(-2)).toBe(pdf.getPage(1).ref);
  expect(pages.at(-1)).toBe(pdf.getPage(2).ref);
});

it('a turned page is read as it is seen, and a protected one gets its tags', async () => {
  const turned = await editing(await report({ rotate: 90 }), async (session) => {
    // on the sheet it stands below "Right", as it is seen on the line of it and to its left
    type(session, 'Typed', 270, 250);
    return serialize(session.doc);
  });
  expect(await read(turned)).toEqual([...PAGE.slice(0, 4), 'P Typed', 'P Right']);
  const locked = await encryptFixture(await report(), 'user', 'owner');
  const out = await editing(
    locked,
    async (session) => {
      type(session, 'Typed', 20, 290);
      return serialize(session.doc);
    },
    'owner',
  );
  expect(await read(out, 0, 'user')).toEqual([...PAGE.slice(0, 2), 'P Typed', ...PAGE.slice(2)]);
});

it('a signed file keeps its structure, and a file without tags gets none', async () => {
  const { id } = await createSelfSignedId({ name: 'Test', password: 'test', days: 1 });
  const signed = await signDocument(await report(), { id, pageIndex: 0 });
  const out = await editing(signed, async (session) => {
    type(session, 'Typed', 20, 290);
    return serialize(session.doc);
  });
  expect(await read(out)).toEqual(PAGE);
  const doc = await PdfDocument.open(out);
  expect(verifySignatures(doc, out)[0]).toMatchObject({ intact: true });
  doc.dispose();

  const plain = await PDFDocument.create();
  plain.addPage([400, 400]);
  const untagged = await editing(await plain.save(), async (session) => {
    type(session, 'Typed', 20, 290);
    return serialize(session.doc);
  });
  expect(Buffer.from(untagged).includes('MCID')).toBe(false);
  expect(await read(untagged)).toEqual([]);
});

it('poppler reads the typed and the edited text in their order', async (context) => {
  try {
    execFileSync('pdfinfo', ['-v'], { stdio: 'ignore' });
  } catch {
    return context.skip();
  }
  const out = await editing(await report(), async (session) => {
    type(session, 'Typed', 20, 290);
    change(session, 'The quick', 'The quick brown fox');
    return serialize(session.doc);
  });
  const dir = mkdtempSync(join(tmpdir(), 'pdf-tags-'));
  try {
    writeFileSync(join(dir, 'a.pdf'), out);
    const tree = execFileSync('pdfinfo', ['-struct-text', join(dir, 'a.pdf')], {
      encoding: 'utf8',
    });
    // word by word, or letter by letter, as the editor draws an edited text
    const words = [...tree.matchAll(/"(.*)"/g)].map(([, text]) => text).join('');
    expect(words.replaceAll(' ', '')).toContain('TitleThequickbrownfoxTypedName:');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
