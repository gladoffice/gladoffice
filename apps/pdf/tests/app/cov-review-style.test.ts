// SPDX-License-Identifier: Apache-2.0
// Review style controls (ribbon) reach new annotations; the properties panel changes existing ones.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import { command, pickColor, pickOption, queryCommand } from './helpers/commands';
import ReviewTab from '@/app/components/ribbon/tabs/ReviewTab.svelte';
import DrawLayer from '@/app/components/stage/DrawLayer.svelte';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import AnnotationProperties from '@/app/components/panels/AnnotationProperties.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations, type AnnotationInfo } from '@/engine/pdfium/annots';
import { rectToDevice } from '@/engine/pdfium/coords';
import { selectionRects } from '@/engine/pdfium/textsel';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { historyStore } from '@/app/stores/historyStore';
import { annotationActions, rgbToHex } from '@/app/annotations/annotationActions';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

const defaultStyle = { ...annotationStore.getState().style };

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
  await documentStore.getState().openBytes({ name: 'style.pdf', bytes: await makeFixture(kind) });
}
function pointer(element: HTMLElement, type: string, x: number, y: number) {
  element.setPointerCapture = vi.fn();
  flushSync(() =>
    fireEvent(element, new MouseEvent(type, { bubbles: true, button: 0, clientX: x, clientY: y })),
  );
}
async function committed(count: number) {
  await waitFor(() => {
    expect(historyStore.getState().past).toHaveLength(count);
    expect(blocked()).toBe(false);
  });
  flushSync();
}
const live = (): AnnotationInfo[] => readAnnotations(documentStore.getState().doc!, 0);
async function saved(): Promise<AnnotationInfo[]> {
  const doc = await PdfDocument.open(documentStore.getState().file!.bytes);
  try {
    return readAnnotations(doc, 0);
  } finally {
    doc.dispose();
  }
}
function choose(input: HTMLInputElement, value: string, type = 'input') {
  flushSync(() => fireEvent[type === 'change' ? 'change' : 'input'](input, { target: { value } }));
}
function drag(layer: HTMLElement, from: [number, number], to: [number, number]) {
  pointer(layer, 'pointerdown', ...from);
  pointer(layer, 'pointermove', ...to);
  pointer(layer, 'pointerup', ...to);
}

it('ribbon highlight colour and opacity reach a new highlight, saved bytes and undo', async () => {
  await open('text');
  renderSvelte(ReviewTab, {});
  await pickColor(command('ribbon.review.highlightColor'), 'Green');
  await pickOption('ribbon.review.opacity', '0.5');
  expect(annotationStore.getState().style).toMatchObject({
    highlightColor: '#00b050',
    opacity: 0.5,
  });
  flushSync(() => fireEvent.click(command('tool.highlight')));
  expect(viewStore.getState().tool).toBe('highlight');
  const doc = documentStore.getState().doc!;
  const text = renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  const layer = text.getByTestId('text-layer-0');
  const start = rectToDevice(doc, 0, selectionRects(doc, 0, 0, 1)[0]!, 1);
  const end = rectToDevice(doc, 0, selectionRects(doc, 0, 4, 1)[0]!, 1);
  drag(
    layer,
    [start.left + start.width / 2, start.top + start.height / 2],
    [end.left + end.width / 2, end.top + end.height / 2],
  );
  await committed(1);
  for (const list of [live(), await saved()]) {
    expect(list).toHaveLength(1);
    expect(list[0]!.subtype).toBe(ANNOT.HIGHLIGHT);
    expect(rgbToHex(list[0]!.color)).toBe('#00b050');
    expect(list[0]!.opacity).toBeCloseTo(0.5, 2);
  }
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
});

it('ribbon stroke, fill, width and opacity reach a new rectangle and its saved bytes', async () => {
  await open('blank');
  renderSvelte(ReviewTab, {});
  await pickColor(command('ribbon.review.stroke'), 'Dark Blue');
  await pickColor(command('ribbon.review.fill'), 'Light Blue');
  await pickOption('ribbon.review.strokeWidth', '4');
  await pickOption('ribbon.review.opacity', '0.75');
  expect(annotationStore.getState().style).toMatchObject({
    strokeColor: '#002060',
    fillColor: '#00b0f0',
    strokeWidth: 4,
    opacity: 0.75,
  });
  flushSync(() => fireEvent.click(command('tool.rect')));
  const draw = renderSvelte(DrawLayer, { pageIndex: 0, zoom: 1 });
  drag(draw.getByTestId('draw-layer-0'), [40, 40], [140, 100]);
  await committed(1);
  for (const list of [live(), await saved()]) {
    const square = list[0]!;
    expect(square.subtype).toBe(ANNOT.SQUARE);
    expect(rgbToHex(square.color)).toBe('#002060');
    expect(rgbToHex(square.interiorColor)).toBe('#00b0f0');
    expect(square.strokeWidth).toBe(4);
    expect(square.opacity).toBeCloseTo(0.75, 2);
  }
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(0);
});

it('ribbon no fill clears the default fill so a new ellipse has no interior colour', async () => {
  await open('blank');
  renderSvelte(ReviewTab, {});
  expect(queryCommand('ribbon.review.noFill')).toBeNull();
  await pickColor(command('ribbon.review.fill'), 'Orange');
  flushSync(() => viewStore.getState().setTool('ellipse'));
  const draw = renderSvelte(DrawLayer, { pageIndex: 0, zoom: 1 });
  const layer = draw.getByTestId('draw-layer-0');
  drag(layer, [40, 40], [140, 100]);
  await committed(1);
  expect(rgbToHex(live()[0]!.interiorColor)).toBe('#ffc000');
  flushSync(() => fireEvent.click(command('ribbon.review.noFill')));
  expect(annotationStore.getState().style.fillColor).toBeNull();
  expect(queryCommand('ribbon.review.noFill')).toBeNull();
  drag(layer, [40, 200], [140, 260]);
  await committed(2);
  const [filled, empty] = await saved();
  expect(filled!.subtype).toBe(ANNOT.CIRCLE);
  expect(rgbToHex(filled!.interiorColor)).toBe('#ffc000');
  expect(empty!.subtype).toBe(ANNOT.CIRCLE);
  expect(empty!.interiorColor).toBeNull();
});

it('annotation properties change stroke, fill, no fill, width and opacity with undo', async () => {
  await open('blank');
  await annotationActions.create(0, {
    subtype: ANNOT.SQUARE,
    rect: { left: 50, bottom: 600, right: 200, top: 700 },
    color: { r: 255, g: 0, b: 0 },
    interiorColor: { r: 0, g: 0, b: 255 },
    strokeWidth: 2,
    opacity: 1,
  });
  expect(annotationStore.getState().selected).toMatchObject({ pageIndex: 0, index: 0 });
  renderSvelte(AnnotationProperties, {});
  let step = 1;
  const next = () => committed(++step);

  await pickColor(command('annot-props.color'), 'Green');
  await next();
  expect(rgbToHex(live()[0]!.color)).toBe('#00b050');

  await pickColor(command('annot-props.fill'), 'Yellow');
  await next();
  expect(rgbToHex(live()[0]!.interiorColor)).toBe('#ffff00');

  flushSync(() => fireEvent.click(command('annot-props.clearFill')));
  await next();
  expect(live()[0]!.interiorColor).toBeNull();
  expect(queryCommand('annot-props.clearFill')).toBeNull();

  const width = command<HTMLInputElement>('annot-props.width');
  fireEvent.input(width, { target: { value: '6' } });
  fireEvent.blur(width);
  await next();
  expect(live()[0]!.strokeWidth).toBe(6);

  choose(command<HTMLInputElement>('annot-props.opacity'), '40', 'change');
  await next();
  expect(live()[0]!.opacity).toBeCloseTo(0.4, 2);

  const [square] = await saved();
  expect(rgbToHex(square!.color)).toBe('#00b050');
  expect(square!.interiorColor).toBeNull();
  expect(square!.strokeWidth).toBe(6);
  expect(square!.opacity).toBeCloseTo(0.4, 2);

  expect(await undoDocumentOp()).toBe(true);
  expect(live()[0]!.opacity).toBe(1);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()[0]!.strokeWidth).toBe(2);
  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(live()[0]!.interiorColor)).toBe('#ffff00');
  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(live()[0]!.interiorColor)).toBe('#0000ff');
  expect(await undoDocumentOp()).toBe(true);
  expect(rgbToHex(live()[0]!.color)).toBe('#ff0000');
});

it("annotation properties change a callout's fill and stroke; a text box has no stroke", async () => {
  await open('blank');
  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 200, bottom: 600, right: 380, top: 660 },
    contents: 'Callout',
    fontSize: 12,
    textColor: { r: 0, g: 0, b: 128 },
    strokeWidth: 2,
    callout: [
      { x: 140, y: 560 },
      { x: 200, y: 630 },
    ],
  });
  renderSvelte(AnnotationProperties, {});
  await pickColor(command('annot-props.fill'), 'Yellow');
  await committed(2);
  await pickColor(command('annot-props.color'), 'Green');
  await committed(3);
  const [callout] = await saved();
  expect(rgbToHex(callout!.interiorColor)).toBe('#ffff00');
  expect(rgbToHex(callout!.color)).toBe('#00b050');
  const bytes = new TextDecoder('latin1').decode(documentStore.getState().file!.bytes);
  // /C is what PDFium and Acrobat fill a FreeText with; /DA keeps the text colour
  expect(bytes).toMatch(/\/C ?\[ ?1 1 0\]/);
  expect(bytes).toMatch(/\/DA ?\([\d. ]+ RG 0 0 \.50196081 rg /);

  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 50, bottom: 600, right: 150, top: 650 },
    contents: 'Box',
    fontSize: 12,
  });
  flushSync();
  expect(queryCommand('annot-props.fill')).not.toBeNull();
  expect(queryCommand('annot-props.color')).toBeNull();
});

it('annotation properties change a text box font size with undo', async () => {
  await open('blank');
  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 50, bottom: 600, right: 250, top: 650 },
    contents: 'Sized',
    fontSize: 12,
  });
  renderSvelte(AnnotationProperties, {});
  const size = command<HTMLInputElement>('annot-props.fontSize');
  expect(size).toHaveValue('12');
  fireEvent.input(size, { target: { value: '24' } });
  fireEvent.blur(size);
  await committed(2);
  expect(live()[0]!.fontSize).toBe(24);
  expect((await saved())[0]!.fontSize).toBe(24);
  expect(await undoDocumentOp()).toBe(true);
  expect(live()[0]!.fontSize).toBe(12);
});
