// SPDX-License-Identifier: Apache-2.0
// Coverage: the Edit tab's text controls, clicked in the rendered ribbon, change the selected
// runs, Undo restores them, and the saved PDF carries the change.
import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent } from '@testing-library/dom';
import { flushSync } from 'svelte';
import '../engine/helpers/pdfium';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import EditTab from '@/app/components/ribbon/tabs/EditTab.svelte';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';
import { currentDocumentBytes, editorStore, enterEditMode } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { undoEditorOp } from '@/app/document/runDocumentOp';
import { openForEditing, readPage } from '@/engine/text/session';
import { setFallbackFontSource } from '@/engine/text/config';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';
import { toLatin1 } from '@/engine/text/pdfdoc/bytes';
import type { TextRunSnapshot } from '@/engine/text/types';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { singleContentPdf } from '../engine/text/pdfFixtures';

const SUBSET = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));
const PARAGRAPH = new Uint8Array(readFileSync('tests/fixtures/stirling/paragraph-sample.pdf'));
const FOX = 'The quick brown fox jumps over the lazy dog.';
const PACK = 'Pack my box with five dozen liquor jugs. 0123456789';
const BASE14 = singleContentPdf(
  'BT /F1 12 Tf 72 700 Td (HELLO WORLD. THIS IS LOUD) Tj ET\n' +
    'BT /F1 12 Tf 72 660 Td (second line here) Tj ET',
);

beforeAll(async () => {
  await initI18n();
  await changeLanguage('en');
});
beforeEach(() => {
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  viewStore.getState().setTool('hand');
});

async function openInEditor(bytes: Uint8Array) {
  await documentStore.getState().openBytes({ name: 'test.pdf', bytes });
  await enterEditMode();
  readPage(editorStore, 0);
  renderSvelte(EditTab, {});
}

function runs(): TextRunSnapshot[] {
  return editorStore.getState().pages[0]!.runs;
}
function runWith(text: string): TextRunSnapshot {
  const run = runs().find((r) => r.text.includes(text));
  if (!run) throw new Error(`no run with ${text}`);
  return run;
}
/** Text the user added: a standard-font (Helvetica) run, the kind Bold can flip. */
function addText(): TextRunSnapshot {
  const cmd = new InsertTextCommand({ pageIndex: 0, x: 72, y: 400, text: 'Added words' });
  editorStore.dispatch(cmd);
  return runs().find((r) => r.id === cmd.insertedRunId)!;
}
function select(...ids: string[]) {
  flushSync(() => editorStore.selection.selectMany(ids));
}
const button = (id: string) => command(id);
function click(id: string) {
  const b = button(id);
  expect(b).toBeEnabled();
  flushSync(() => b.click());
}
async function undo() {
  expect(await undoEditorOp()).toBe(true);
  flushSync();
}

/** The saved PDF, reopened: its page text, its runs and its raw bytes. */
async function saved() {
  const bytes = (await currentDocumentBytes())!;
  const plain = await PdfDocument.open(bytes);
  const session = await openForEditing(bytes);
  try {
    return {
      bytes,
      text: extractPageText(plain, 0),
      runs: readPage(session.store, 0).runs,
    };
  } finally {
    plain.dispose();
    session.pdf.dispose();
  }
}

/** Lines' right edges of a paragraph run, from the live model. */
function lineEdges(runId: string) {
  const run = editorStore.document!.page(0).findRun(runId)!;
  return run.paragraphLineSlots.map((s) => ({
    left: Math.min(...s.mergedFromBounds.map((b) => b.x)),
    right: Math.max(...s.mergedFromBounds.map((b) => b.right)),
  }));
}

describe('PDF Edit tab: Font group', () => {
  it('Bold switches the run to the bold face, Undo restores it, the saved PDF names Helvetica-Bold', async () => {
    await openInEditor(SUBSET);
    const run = addText();
    expect(run.fontId).toBe('base14:Helvetica');
    select(run.id);
    expect(button('ribbon.edit.font.bold').getAttribute('aria-pressed')).toBe('false');
    click('ribbon.edit.font.bold');
    await expect.poll(() => runWith('Added words').fontId).toMatch(/Helvetica-Bold/);
    expect(button('ribbon.edit.font.bold').getAttribute('aria-pressed')).toBe('true');
    await undo();
    expect(runWith('Added words').fontId).toBe(run.fontId);
    click('ribbon.edit.font.bold');
    await expect.poll(() => runWith('Added words').fontId).toMatch(/Helvetica-Bold/);
    const out = await saved();
    expect(toLatin1(out.bytes)).toMatch(/\/BaseFont\s*\/Helvetica-Bold/);
    expect(out.text).toContain('Added words');
  });

  it('Italic switches the run to the oblique face, Undo restores it, the saved PDF names Helvetica-Oblique', async () => {
    await openInEditor(SUBSET);
    const run = addText();
    select(run.id);
    click('ribbon.edit.font.italic');
    await expect.poll(() => runWith('Added words').fontId).toMatch(/Helvetica-Oblique/);
    await undo();
    expect(runWith('Added words').fontId).toBe(run.fontId);
    click('ribbon.edit.font.italic');
    await expect.poll(() => runWith('Added words').fontId).toMatch(/Helvetica-Oblique/);
    expect(toLatin1((await saved()).bytes)).toMatch(/\/BaseFont\s*\/Helvetica-Oblique/);
  });

  it('Size sets the font size of every selected run in one undo step and saves it', async () => {
    await openInEditor(SUBSET);
    select(runWith(FOX).id, runWith(PACK).id);
    const size = command<HTMLSelectElement>('ribbon.edit.font.size');
    expect(size.value).toBe('');
    flushSync(() => fireEvent.change(size, { target: { value: '24' } }));
    expect(runWith(FOX).fontSize).toBe(24);
    expect(runWith(PACK).fontSize).toBe(24);
    await undo();
    expect(runWith(FOX).fontSize).toBe(14);
    expect(runWith(PACK).fontSize).toBe(12);
    flushSync(() => fireEvent.change(size, { target: { value: '24' } }));
    const out = await saved();
    for (const text of ['quick brown fox', 'Pack my box'])
      expect(out.runs.find((r) => r.text.includes(text))!.fontSize).toBeCloseTo(24, 1);
    expect(out.runs.find((r) => r.text.includes('Bold headline'))!.fontSize).toBe(14);
  });

  it('Fill recolours the selected run, Undo restores it, the saved PDF keeps the colour', async () => {
    await openInEditor(SUBSET);
    select(runWith(FOX).id);
    const fill = command<HTMLInputElement>('ribbon.edit.font.fill');
    flushSync(() => fireEvent.input(fill, { target: { value: '#ff0000' } }));
    expect(runWith(FOX).fill).toEqual({ r: 255, g: 0, b: 0, a: 255 });
    expect(runWith(PACK).fill).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    await undo();
    expect(runWith(FOX).fill).toEqual({ r: 0, g: 0, b: 0, a: 255 });
    flushSync(() => fireEvent.input(fill, { target: { value: '#ff0000' } }));
    const out = await saved();
    expect(out.runs.find((r) => r.text.includes('quick brown fox'))!.fill).toEqual({
      r: 255,
      g: 0,
      b: 0,
      a: 255,
    });
  });

  it('Outline strokes the selected run, Undo removes it, the saved PDF keeps the outline', async () => {
    await openInEditor(SUBSET);
    select(runWith(FOX).id);
    const outline = command<HTMLInputElement>('ribbon.edit.font.outline');
    flushSync(() => fireEvent.input(outline, { target: { value: '#0000ff' } }));
    let run = runWith(FOX);
    expect(run.renderMode).toBe(2);
    expect(run.stroke).toEqual({ r: 0, g: 0, b: 255, a: 255 });
    expect(run.strokeWidth).toBe(0.5);
    await undo();
    run = runWith(FOX);
    expect(run.renderMode).toBeUndefined();
    expect(run.stroke).toBeUndefined();
    flushSync(() => fireEvent.input(outline, { target: { value: '#0000ff' } }));
    const reread = (await saved()).runs.find((r) => r.text.includes('quick brown fox'))!;
    expect(reread.renderMode).toBe(2);
    expect(reread.stroke).toEqual({ r: 0, g: 0, b: 255, a: 255 });
  });
});

describe('PDF Edit tab: Paragraph group', () => {
  for (const [name, title, check] of [
    [
      'ribbon.edit.align.right',
      'Align right lines up the right edges of the selected paragraph and Undo restores them',
      (edges: { left: number; right: number }[]) => {
        for (const e of edges) expect(e.right).toBeCloseTo(edges[0]!.right, 2);
      },
    ],
    [
      'ribbon.edit.align.center',
      'Center lines up the line centres of the selected paragraph and Undo restores them',
      (edges: { left: number; right: number }[]) => {
        const mid = (e: { left: number; right: number }) => (e.left + e.right) / 2;
        for (const e of edges) expect(mid(e)).toBeCloseTo(mid(edges[0]!), 2);
      },
    ],
  ] as const) {
    it(title, async () => {
      await openInEditor(PARAGRAPH);
      const para = runWith('First line of the body');
      expect(button(name)).toBeDisabled();
      select(para.id);
      const before = lineEdges(para.id);
      click(name);
      const after = lineEdges(para.id);
      check(after);
      expect(after).not.toEqual(before);
      await undo();
      expect(lineEdges(para.id)).toEqual(before);
    });
  }

  it('Align left brings right-aligned lines back to one left edge and Undo restores them', async () => {
    await openInEditor(PARAGRAPH);
    const para = runWith('First line of the body');
    select(para.id);
    click('ribbon.edit.align.right');
    const right = lineEdges(para.id);
    click('ribbon.edit.align.left');
    const left = lineEdges(para.id);
    for (const e of left) expect(e.left).toBeCloseTo(left[0]!.left, 2);
    expect(left).not.toEqual(right);
    await undo();
    expect(lineEdges(para.id)).toEqual(right);
    // The aligned lines reach the saved PDF.
    click('ribbon.edit.align.left');
    await undo();
    await undo();
    click('ribbon.edit.align.right');
    const out = await saved();
    const savedRights = out.runs
      .filter((r) => r.fontSize < 15)
      .map((r) => r.bounds.x + r.bounds.width);
    expect(Math.max(...savedRights) - Math.min(...savedRights)).toBeLessThan(1.5);
  });

  it('Merge joins the selected runs into one paragraph, clears the selection, and Undo splits them', async () => {
    await openInEditor(SUBSET);
    const fox = runWith(FOX);
    const pack = runWith(PACK);
    select(fox.id);
    expect(button('ribbon.edit.paragraph.merge')).toBeDisabled();
    select(fox.id, pack.id);
    click('ribbon.edit.paragraph.merge');
    expect(runs()).toHaveLength(2);
    expect(runWith(FOX).text).toBe(`${FOX}\n${PACK}`);
    expect(editorStore.selection.value.runIds).toEqual([]);
    await undo();
    expect(runs().map((r) => r.text)).toEqual([FOX, PACK, 'Bold headline text']);
  });

  it('Ungroup splits the selected paragraph into its lines and Undo regroups them', async () => {
    await openInEditor(PARAGRAPH);
    const para = runWith('First line of the body');
    select(para.id);
    click('ribbon.edit.paragraph.ungroup');
    const lines = para.text.split('\n');
    for (const line of lines) expect(runs().some((r) => r.text === line)).toBe(true);
    expect(editorStore.selection.value.runIds).toEqual([]);
    await undo();
    expect(runWith('First line of the body').text).toBe(para.text);
    expect(runWith('First line of the body').paragraphSlotCount).toBe(4);
  });

  it('Wrap toggles the editor between growing and wrapping text boxes', async () => {
    await openInEditor(SUBSET);
    const initial = editorStore.getState().widthMode;
    click('ribbon.edit.paragraph.wrap');
    const next = initial === 'wrap' ? 'grow' : 'wrap';
    expect(editorStore.getState().widthMode).toBe(next);
    const flipped = button('ribbon.edit.paragraph.wrap');
    expect(flipped.getAttribute('aria-pressed')).toBe(String(next === 'wrap'));
    flushSync(() => flipped.click());
    expect(editorStore.getState().widthMode).toBe(initial);
  });
});

describe('PDF Edit tab: Change case', () => {
  async function chooseCase(id: string) {
    click('ribbon.edit.case.menu');
    const item = command(id);
    flushSync(() => item.click());
  }

  for (const [id, title, expected] of [
    [
      'ribbon-menu.edit.case.upper',
      'UPPERCASE rewrites every selected run in one undo step and saves the text',
      ['HELLO WORLD. THIS IS LOUD', 'SECOND LINE HERE'],
    ],
    [
      'ribbon-menu.edit.case.lower',
      'lowercase rewrites every selected run in one undo step and saves the text',
      ['hello world. this is loud', 'second line here'],
    ],
    [
      'ribbon-menu.edit.case.title',
      'Title Case rewrites every selected run in one undo step and saves the text',
      ['Hello World. This Is Loud', 'Second Line Here'],
    ],
    [
      'ribbon-menu.edit.case.sentence',
      'Sentence case rewrites every selected run in one undo step and saves the text',
      ['Hello world. This is loud', 'Second line here'],
    ],
  ] as const) {
    it(title, async () => {
      await openInEditor(BASE14);
      const first = runWith('HELLO');
      const second = runWith('second line');
      select(first.id, second.id);
      await chooseCase(id);
      expect(runs().map((r) => r.text)).toEqual(expected);
      await undo();
      expect(runs().map((r) => r.text)).toEqual(['HELLO WORLD. THIS IS LOUD', 'second line here']);
      await chooseCase(id);
      const out = await saved();
      for (const line of expected) expect(out.text).toContain(line);
    });
  }
});

describe('PDF Edit tab: Insert group', () => {
  it('Add text arms the add-text tool and a second click returns to editing', async () => {
    await openInEditor(SUBSET);
    viewStore.getState().setTool('edit');
    flushSync();
    const add = command('ribbon.edit.addText');
    flushSync(() => add.click());
    expect(viewStore.getState().tool).toBe('addText');
    expect(add.getAttribute('aria-pressed')).toBe('true');
    flushSync(() => add.click());
    expect(viewStore.getState().tool).toBe('edit');
  });
});
