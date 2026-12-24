// SPDX-License-Identifier: Apache-2.0
// Review tools placed through their stage layers: markup, text box, callout, shapes, eraser, comment delete.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command } from './helpers/commands';
import DrawLayer from '@/app/components/stage/DrawLayer.svelte';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import AnnotLayer from '@/app/components/stage/AnnotLayer.svelte';
import CommentsPanel from '@/app/components/panels/CommentsPanel.svelte';
import ReviewTab from '@/app/components/ribbon/tabs/ReviewTab.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations, type AnnotationInfo } from '@/engine/pdfium/annots';
import { rectToDevice } from '@/engine/pdfium/coords';
import { selectionRects } from '@/engine/pdfium/textsel';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore, type Tool } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { historyStore } from '@/app/stores/historyStore';
import { annotationActions, rgbToHex } from '@/app/annotations/annotationActions';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

const defaultStyle = { ...annotationStore.getState().style };
// The blank fixture is an A4 portrait page: at zoom 1, device (x, y) is page (x, 842 - y).
const H = 842;

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.getState().setTool('hand');
  annotationStore.setState({ style: { ...defaultStyle }, selected: null, editing: null });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  annotationStore.setState({ style: { ...defaultStyle }, selected: null, editing: null });
  vi.restoreAllMocks();
});

async function open(kind: 'blank' | 'text') {
  await documentStore.getState().openBytes({ name: 'tools.pdf', bytes: await makeFixture(kind) });
}
function pointer(element: HTMLElement, type: string, x: number, y: number, detail = 1) {
  element.setPointerCapture = vi.fn();
  flushSync(() =>
    fireEvent(
      element,
      new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y, detail }),
    ),
  );
}
async function committed(count: number) {
  await waitFor(() => {
    expect(historyStore.getState().past).toHaveLength(count);
    expect(blocked()).toBe(false);
  });
  flushSync();
}
function drag(layer: HTMLElement, from: [number, number], to: [number, number]) {
  pointer(layer, 'pointerdown', ...from);
  pointer(layer, 'pointermove', ...to);
  pointer(layer, 'pointerup', ...to);
}
const live = (): AnnotationInfo[] => readAnnotations(documentStore.getState().doc!, 0);
const savedText = () => new TextDecoder('latin1').decode(documentStore.getState().file!.bytes);
async function saved(): Promise<AnnotationInfo[]> {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return readAnnotations(doc, 0);
  } finally {
    doc.dispose();
  }
}
function drawLayer(tool: Tool) {
  viewStore.getState().setTool(tool);
  return renderSvelte(DrawLayer, { pageIndex: 0, zoom: 1 }).getByTestId('draw-layer-0');
}

it('underline, strikeout and squiggly tools mark the dragged text in the stroke colour', async () => {
  await open('text');
  annotationStore.getState().setStyle({ strokeColor: '#2255aa' });
  const doc = documentStore.getState().doc!;
  const layer = renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 }).getByTestId('text-layer-0');
  const first = selectionRects(doc, 0, 0, 1)[0]!;
  const last = selectionRects(doc, 0, 4, 1)[0]!;
  const start = rectToDevice(doc, 0, first, 1);
  const end = rectToDevice(doc, 0, last, 1);
  const tools = [
    ['underline', ANNOT.UNDERLINE],
    ['strikeout', ANNOT.STRIKEOUT],
    ['squiggly', ANNOT.SQUIGGLY],
  ] as const;
  for (const [i, [tool]] of tools.entries()) {
    flushSync(() => viewStore.getState().setTool(tool));
    drag(
      layer,
      [start.left + start.width / 2, start.top + start.height / 2],
      [end.left + end.width / 2, end.top + end.height / 2],
    );
    await committed(i + 1);
    expect(annotationStore.getState().textSelection).toBeNull();
  }
  const list = await saved();
  expect(list.map((a) => a.subtype)).toEqual(tools.map(([, subtype]) => subtype));
  for (const markup of list) {
    expect(rgbToHex(markup.color)).toBe('#2255aa');
    expect(markup.quads!.length).toBeGreaterThan(0);
    expect(markup.quads![0]!.left).toBeCloseTo(first.left, 0);
    expect(markup.quads!.at(-1)!.right).toBeCloseTo(last.right, 0);
  }
  expect(await undoDocumentOp()).toBe(true);
  expect(live().map((a) => a.subtype)).toEqual([ANNOT.UNDERLINE, ANNOT.STRIKEOUT]);
});

it('text box tool places a default-size box with the style fill and opens its editor', async () => {
  await open('blank');
  annotationStore.getState().setStyle({ fillColor: '#fff3c4', fontSize: 10, textColor: '#000080' });
  const layer = drawLayer('textbox');
  pointer(layer, 'pointerdown', 100, 100);
  pointer(layer, 'pointerup', 100, 100);
  await committed(1);
  await waitFor(() => expect(annotationStore.getState().editing).not.toBeNull());
  const box = live()[0]!;
  expect(box.subtype).toBe(ANNOT.FREETEXT);
  expect(box.rect.left).toBeCloseTo(100, 0);
  expect(box.rect.top).toBeCloseTo(H - 100, 0);
  expect(box.rect.right - box.rect.left).toBeCloseTo(180, 0);
  expect(box.rect.top - box.rect.bottom).toBeCloseTo(24, 0);
  expect(box.fontSize).toBe(10);
  expect(rgbToHex(box.interiorColor)).toBe('#fff3c4');
  expect(annotationStore.getState().editing).toMatchObject({ pageIndex: 0, name: box.name });
  expect(rgbToHex((await saved())[0]!.interiorColor)).toBe('#fff3c4');
  // the fill PDFium draws (/C); without a callout line the border takes the text colour
  expect(savedText()).toMatch(/\/C ?\[ ?1 \.95294118 \.76862746\]/);
  expect(rgbToHex((await saved())[0]!.color)).toBe('#000080');
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
});

it('callout tool draws a box in the picked fill and stroke with a leader line', async () => {
  await open('blank');
  annotationStore.getState().setStyle({ strokeColor: '#008800', fillColor: '#fff3c4' });
  const layer = drawLayer('callout');
  drag(layer, [200, 100], [380, 160]);
  await committed(1);
  const callout = (await saved())[0]!;
  expect(callout.subtype).toBe(ANNOT.FREETEXT);
  expect(callout.rect).toMatchObject({ left: 200, right: 380, top: H - 100, bottom: H - 160 });
  expect(rgbToHex(callout.color)).toBe('#008800');
  expect(rgbToHex(callout.interiorColor)).toBe('#fff3c4');
  expect(callout.strokeWidth).toBeGreaterThanOrEqual(1);
  const text = savedText();
  expect(text).toMatch(/\/IT\s*\/FreeTextCallout/);
  expect(text).toMatch(/\/CL\s*\[/);
  // PDFium fills a FreeText with its /C
  expect(text).toMatch(/\/C ?\[ ?1 \.95294118 \.76862746\]/);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
  // without a fill the box stays clear
  annotationStore.getState().setStyle({ fillColor: null });
  drag(layer, [200, 100], [380, 160]);
  await committed(1);
  expect((await saved())[0]!.interiorColor).toBeNull();
  expect(savedText()).not.toMatch(/\/C ?\[/);
});

it('ellipse, line and arrow tools draw their shapes from the drag', async () => {
  await open('blank');
  annotationStore.getState().setStyle({ strokeColor: '#aa00aa', strokeWidth: 3 });
  const layer = drawLayer('ellipse');
  drag(layer, [50, 50], [150, 120]);
  await committed(1);
  flushSync(() => viewStore.getState().setTool('line'));
  drag(layer, [50, 200], [250, 260]);
  await committed(2);
  flushSync(() => viewStore.getState().setTool('arrow'));
  drag(layer, [50, 300], [250, 300]);
  await committed(3);
  // A click without a drag draws nothing.
  pointer(layer, 'pointerdown', 300, 300);
  pointer(layer, 'pointerup', 301, 301);
  const [ellipse, line, arrow] = await saved();
  expect(ellipse!.subtype).toBe(ANNOT.CIRCLE);
  expect(ellipse!.rect).toMatchObject({ left: 50, right: 150, top: H - 50, bottom: H - 120 });
  for (const shape of [ellipse!, line!, arrow!]) {
    expect(rgbToHex(shape.color)).toBe('#aa00aa');
    expect(shape.strokeWidth).toBe(3);
  }
  expect(line!.subtype).toBe(ANNOT.LINE);
  expect(line!.line).toEqual([
    { x: 50, y: H - 200 },
    { x: 250, y: H - 260 },
  ]);
  expect(arrow!.subtype).toBe(ANNOT.LINE);
  expect(arrow!.line).toEqual([
    { x: 50, y: H - 300 },
    { x: 250, y: H - 300 },
  ]);
  const endings = [...savedText().matchAll(/\/LE\s*\[\s*\/(\w+)\s*\/(\w+)\s*\]/g)].map((m) =>
    m.slice(1).join(' '),
  );
  expect(endings).toEqual(['None None', 'None ClosedArrow']);
  expect(historyStore.getState().past).toHaveLength(3);
});

it('polyline tool collects clicks and finishes on Enter or a double click', async () => {
  await open('blank');
  const layer = drawLayer('polyline');
  for (const [x, y] of [
    [20, 20],
    [80, 40],
    [120, 100],
  ] as const)
    pointer(layer, 'pointerdown', x, y);
  pointer(layer, 'pointermove', 150, 150);
  expect(layer.querySelector('polyline')).toHaveAttribute('points', '20,20 80,40 120,100 150,150');
  flushSync(() => fireEvent.keyDown(layer, { key: 'Enter' }));
  await committed(1);
  pointer(layer, 'pointerdown', 300, 300);
  pointer(layer, 'pointerdown', 360, 320);
  pointer(layer, 'pointerdown', 360, 320, 2);
  await committed(2);
  const [first, second] = await saved();
  expect(first!.subtype).toBe(ANNOT.POLYLINE);
  expect(first!.vertices).toEqual([
    { x: 20, y: H - 20 },
    { x: 80, y: H - 40 },
    { x: 120, y: H - 100 },
  ]);
  expect(rgbToHex(first!.color)).toBe(defaultStyle.strokeColor);
  expect(second!.subtype).toBe(ANNOT.POLYLINE);
  expect(second!.vertices).toEqual([
    { x: 300, y: H - 300 },
    { x: 360, y: H - 320 },
  ]);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(1);
});

it('the eraser deletes a clicked pencil stroke and leaves other annotations alone', async () => {
  await open('blank');
  await annotationActions.create(0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 300, bottom: 600, right: 400, top: 700 },
  });
  await annotationActions.create(
    0,
    {
      subtype: ANNOT.INK,
      paths: [
        [
          { x: 50, y: 700 },
          { x: 150, y: 650 },
        ],
      ],
    },
    false,
  );
  annotationStore.getState().select(null);
  viewStore.getState().setTool('eraser');
  const props = createComponentProps({ pageIndex: 0, zoom: 1, revision: 0 });
  const view = renderSvelte(AnnotLayer, props);
  const refresh = () =>
    flushSync(() => {
      props.revision = documentStore.getState().pageRevisions[0] ?? 0;
    });
  refresh();
  pointer(view.getByTestId('annot-0-0'), 'pointerdown', 350, 200);
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(historyStore.getState().past).toHaveLength(2);
  expect(annotationStore.getState().selected).toBeNull();
  expect(live().map((a) => a.subtype)).toEqual([ANNOT.SQUARE, ANNOT.INK]);
  const ink = view.getByTestId('annot-0-1');
  expect(ink).toHaveAttribute('data-subtype', String(ANNOT.INK));
  pointer(ink, 'pointerdown', 100, 170);
  await committed(3);
  expect((await saved()).map((a) => a.subtype)).toEqual([ANNOT.SQUARE]);
  refresh();
  expect(view.queryByTestId('annot-0-1')).toBeNull();
  expect(await undoDocumentOp()).toBe(true);
  expect(live().map((a) => a.subtype)).toEqual([ANNOT.SQUARE, ANNOT.INK]);
});

it('comments panel deletes a reply and a root comment with its replies, with undo', async () => {
  await open('blank');
  await annotationActions.create(0, {
    subtype: ANNOT.TEXT,
    rect: { left: 50, bottom: 700, right: 70, top: 720 },
    contents: 'Root note',
  });
  await annotationActions.create(0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 300, bottom: 600, right: 400, top: 700 },
    contents: 'Other',
  });
  await annotationActions.reply(0, 0, 'First reply');
  await annotationActions.reply(0, 0, 'Second reply');
  const view = renderSvelte(CommentsPanel, {});
  const roots = () => live().filter((a) => !a.inReplyTo);
  const replies = () => live().filter((a) => a.inReplyTo);
  expect(replies().map((a) => a.contents)).toEqual(['First reply', 'Second reply']);
  const first = replies().find((a) => a.contents === 'First reply')!;
  const reply = view.getByTestId(`comment-0-${first.index}`);
  flushSync(() => fireEvent.click(command('comments.delete.reply', reply)));
  await committed(5);
  expect(replies().map((a) => a.contents)).toEqual(['Second reply']);
  flushSync(() => fireEvent.click(command('comments.delete', view.getByTestId('comment-0-0'))));
  await committed(6);
  expect(roots().map((a) => a.contents)).toEqual(['Other']);
  expect(replies()).toHaveLength(0);
  expect((await saved()).map((a) => a.contents)).toEqual(['Other']);
  expect(view.getByText('1 comment(s)')).toBeTruthy();
  expect(await undoDocumentOp()).toBe(true);
  expect(roots().map((a) => a.contents)).toEqual(['Root note', 'Other']);
  expect(replies().map((a) => a.contents)).toEqual(['Second reply']);
});

it('Comment tool from the Review tab places a sticky note where clicked, opens the comments panel, saves and undoes', async () => {
  await open('blank');
  viewStore.getState().setLeftPanel(null);
  renderSvelte(ReviewTab, {});
  flushSync();
  const button = command('tool.note');
  flushSync(() => fireEvent.click(button));
  expect(viewStore.getState().tool).toBe('note');
  expect(button).toHaveAttribute('aria-pressed', 'true');
  const layer = renderSvelte(DrawLayer, { pageIndex: 0, zoom: 1 }).getByTestId('draw-layer-0');
  pointer(layer, 'pointerdown', 100, 100);
  pointer(layer, 'pointerup', 100, 100);
  await committed(1);
  const [note] = live();
  expect(note!.subtype).toBe(ANNOT.TEXT);
  expect(note!.rect.left).toBeCloseTo(100, 0);
  expect(note!.rect.top).toBeCloseTo(H - 100, 0);
  expect(viewStore.getState().leftPanel).toBe('comments');
  const [stored] = await saved();
  expect(stored).toMatchObject({ subtype: ANNOT.TEXT, name: note!.name });
  expect(stored!.rect.left).toBeCloseTo(100, 0);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
  expect(await saved()).toHaveLength(0);
});
