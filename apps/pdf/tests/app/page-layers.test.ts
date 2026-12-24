// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { createComponentProps } from '@gladoffice/ui/svelte/component-props';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import LinkLayer from '@/app/components/stage/LinkLayer.svelte';
import FindLayer from '@/app/components/stage/FindLayer.svelte';
import TextLayer from '@/app/components/stage/TextLayer.svelte';
import AnnotLayer from '@/app/components/stage/AnnotLayer.svelte';
import DrawLayer from '@/app/components/stage/DrawLayer.svelte';
import FormLayer from '@/app/components/stage/FormLayer.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { buildClassicPdf, streamBody } from '../engine/text/pdfFixtures';
import { recordToasts } from './toasts';
import { PdfDocument } from '@/engine/pdfium/document';
import { addLink } from '@/engine/pdfium/links';
import { searchPage, selectionRects } from '@/engine/pdfium/textsel';
import { rectToDevice } from '@/engine/pdfium/coords';
import { ANNOT, readAnnotations } from '@/engine/pdfium/annots';
import { createField, FIELD, FIELD_FLAG, allFields } from '@/engine/pdfium/forms';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { annotationStore } from '@/app/stores/annotationStore';
import { historyStore } from '@/app/stores/historyStore';
import { annotationActions } from '@/app/annotations/annotationActions';
import { blocked, redoDocumentOp, undoDocumentOp } from '@/app/document/runDocumentOp';
import { setPlatform, type Platform } from '@/platform';
import { initI18n, changeLanguage } from '@/app/i18n.svelte';

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.getState().setTool('hand');
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  vi.restoreAllMocks();
});
async function open(bytes: Uint8Array) {
  await documentStore.getState().openBytes({ name: 'layers.pdf', bytes });
}
function pointer(element: HTMLElement, type: string, x: number, y: number, detail = 1) {
  element.setPointerCapture = vi.fn();
  flushSync(() =>
    fireEvent(
      element,
      new MouseEvent(type, {
        bubbles: true,
        button: 0,
        clientX: x,
        clientY: y,
        detail,
      }),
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

it('PDF page links preserve zoomed hit boxes and navigate their targets', async () => {
  const doc = await PdfDocument.open(await makeFixture('two-pages'));
  const rect = { left: 10, bottom: 20, right: 100, top: 50 };
  addLink(doc, 0, rect, { pageIndex: 1 });
  addLink(doc, 0, rect, { uri: 'https://example.com/' });
  addLink(doc, 0, rect, { uri: '/settings' });
  await open(doc.save());
  doc.dispose();
  const openExternal = vi.fn(async () => {});
  setPlatform({ openExternal } as unknown as Platform);
  const props = createComponentProps({ pageIndex: 0, zoom: 2, revision: 0 });
  const view = renderSvelte(LinkLayer, props);
  const internal = view.getByTestId('link-0-0');
  const box = rectToDevice(documentStore.getState().doc!, 0, rect, 2);
  expect(internal).toHaveStyle({
    left: `${box.left}px`,
    top: `${box.top}px`,
    width: `${box.width}px`,
    height: `${box.height}px`,
  });
  expect(internal).toHaveAttribute('title', 'Page 2');
  await changeLanguage('de');
  flushSync();
  expect(internal).toHaveAttribute('title', 'Seite 2');
  await changeLanguage('en');
  flushSync();
  fireEvent.click(internal);
  expect(viewStore.getState().scrollTarget?.page).toBe(1);
  fireEvent.click(view.getByTestId('link-0-1'));
  expect(openExternal).toHaveBeenCalledExactlyOnceWith('https://example.com/');
  // only a web or mail address is an href: a middle click passed to the browser never opens
  // an app route the file names
  expect(view.getByTestId('link-0-1')).toHaveAttribute('href', 'https://example.com/');
  expect(view.getByTestId('link-0-2')).toHaveAttribute('href', '#');
  flushSync(() => {
    props.revision = -1;
  });
  expect(view.queryByTestId('link-0-0')).toBeNull();
});

it('PDF find highlights follow semantic colours, the current hit and page zoom', async () => {
  await open(await makeFixture('text'));
  const doc = documentStore.getState().doc!;
  const hits = searchPage(doc, 0, 'o');
  annotationStore.getState().setFindHits(hits, 0);
  const props = createComponentProps({ pageIndex: 0, zoom: 1 });
  const view = renderSvelte(FindLayer, props);
  const boxes = () => view.container.querySelectorAll<HTMLElement>('.match');
  expect(boxes()).toHaveLength(hits.length);
  expect(boxes()[0]!.style.outline).toBe('1px solid var(--pdf-search-hit-outline)');
  expect(boxes()[0]!.style.background).toBe('var(--pdf-search-hit-active)');
  expect(boxes()[1]!.style.background).toBe('var(--pdf-search-hit)');
  flushSync(() => {
    annotationStore.getState().setFindCurrent(1);
    props.zoom = 2;
  });
  const box = rectToDevice(doc, 0, hits[1]!.rects[0]!, 2);
  expect(boxes()[0]!.style.outline).toBe('');
  expect(boxes()[1]).toHaveStyle({
    left: `${box.left - 1}px`,
    width: `${box.width + 2}px`,
    outline: '1px solid var(--pdf-search-hit-outline)',
  });
  expect(boxes()[0]!.style.background).toBe('var(--pdf-search-hit)');
  expect(boxes()[1]!.style.background).toBe('var(--pdf-search-hit-active)');
  flushSync(() => {
    props.pageIndex = 1;
  });
  expect(boxes()).toHaveLength(0);
});

it('PDF text and redaction selections use semantic colours while markup keeps its colour', async () => {
  await open(await makeFixture('text'));
  const doc = documentStore.getState().doc!;
  const view = renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  const layer = view.getByTestId('text-layer-0');
  const start = rectToDevice(doc, 0, selectionRects(doc, 0, 0, 1)[0]!, 1);
  const end = rectToDevice(doc, 0, selectionRects(doc, 0, 4, 1)[0]!, 1);
  for (const [tool, background] of [
    ['select', 'var(--pdf-selection)'],
    ['redact-text', 'var(--pdf-redaction-selection)'],
    ['highlight', `${annotationStore.getState().style.highlightColor}66`],
  ] as const) {
    flushSync(() => viewStore.getState().setTool(tool));
    pointer(layer, 'pointerdown', start.left + start.width / 2, start.top + start.height / 2);
    pointer(layer, 'pointermove', end.left + end.width / 2, end.top + end.height / 2);
    expect(annotationStore.getState().textSelection).toMatchObject({ start: 0, count: 5 });
    const box = layer.querySelector<HTMLElement>('.mark')!;
    expect(box).toHaveStyle({ background });
  }
});

it.each([
  ['of a scan', 'q 200 0 0 200 0 0 cm /Im Do Q BT /F1 24 Tf 3 Tr 100 100 Td (Secret) Tj ET', 92],
  // as recognized over print whose font does not tell its letters; the point is on the layer only
  [
    'over printed letters, by a double click',
    'BT /F1 24 Tf 100 100 Td (VHFUHW) Tj 3 Tr 0 6 Td (Secret) Tj ET',
    79,
    2,
  ],
])('PDF Mark text over the hidden text %s marks nothing and asks for an area', async (...test) => {
  const [, draw, y, detail = 1] = test;
  await open(
    buildClassicPdf(
      [
        { num: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
        { num: 2, body: '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 200 200] >>' },
        {
          num: 3,
          body: '<< /Type /Page /Parent 2 0 R /Contents 4 0 R /Resources << /XObject << /Im 5 0 R >> /Font << /F1 6 0 R >> >> >>',
        },
        { num: 4, body: streamBody('', draw) },
        {
          num: 5,
          body: streamBody(
            '/Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8',
            'x',
          ),
        },
        { num: 6, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
      ],
      1,
    ),
  );
  const toasts = recordToasts();
  viewStore.getState().setTool('redact-text');
  const view = renderSvelte(TextLayer, { pageIndex: 0, zoom: 1 });
  const layer = view.getByTestId('text-layer-0');
  pointer(layer, 'pointerdown', 104, y, detail);
  pointer(layer, 'pointermove', 160, y);
  pointer(layer, 'pointerup', 160, y);
  expect(toasts).toMatchObject([
    { text: expect.stringMatching(/hidden or lies under a picture.*Use Mark area/), kind: 'error' },
  ]);
  expect(readAnnotations(documentStore.getState().doc!, 0)).toEqual([]);
});

it('PDF annotations move, resize and edit with undo through page hit boxes', async () => {
  await open(await makeFixture('blank'));
  await annotationActions.create(0, {
    subtype: ANNOT.FREETEXT,
    rect: { left: 20, bottom: 700, right: 120, top: 740 },
    contents: 'Original',
    fontSize: 12,
  });
  const view = renderSvelte(AnnotLayer, { pageIndex: 0, zoom: 2, revision: 0 });
  const item = () => view.getByTestId('annot-0-0');
  const before = readAnnotations(documentStore.getState().doc!, 0)[0]!.rect;
  pointer(item(), 'pointerdown', 40, 204);
  pointer(item(), 'pointermove', 60, 224);
  expect(item()).toHaveStyle({ left: '60px', top: '224px' });
  pointer(item(), 'pointerup', 60, 224);
  await committed(2);
  expect(readAnnotations(documentStore.getState().doc!, 0)[0]!.rect.left).toBe(before.left + 10);
  const handle = item().querySelector<HTMLElement>('[data-handle="se"]')!;
  pointer(handle, 'pointerdown', 260, 304);
  pointer(handle, 'pointermove', 280, 324);
  pointer(handle, 'pointerup', 280, 324);
  await committed(3);
  expect(item()).toHaveStyle({ width: '220px', height: '100px' });
  flushSync(() => fireEvent.dblClick(item()));
  const editor = view.getByTestId('freetext-editor');
  expect(editor).toHaveFocus();
  expect(editor).toHaveValue('Original');
  fireEvent.input(editor, { target: { value: 'Edited' } });
  fireEvent.blur(editor);
  await committed(4);
  expect(item()).toHaveAttribute('title', 'Edited');
  expect(await undoDocumentOp()).toBe(true);
  flushSync();
  expect(item()).toHaveAttribute('title', 'Original');
  flushSync(() => fireEvent.dblClick(item()));
  fireEvent.input(view.getByTestId('freetext-editor'), { target: { value: 'Discard' } });
  flushSync(() => fireEvent.keyDown(view.getByTestId('freetext-editor'), { key: 'Escape' }));
  expect(view.queryByTestId('freetext-editor')).toBeNull();
  expect(item()).toHaveAttribute('title', 'Original');
});

it('PDF drawing previews commit shapes and ink and finish polygons from the keyboard', async () => {
  await open(await makeFixture('blank'));
  viewStore.getState().setTool('rect');
  const view = renderSvelte(DrawLayer, { pageIndex: 0, zoom: 2 });
  const layer = view.getByTestId('draw-layer-0');
  pointer(layer, 'pointerdown', 20, 20);
  pointer(layer, 'pointermove', 100, 60);
  expect(layer.querySelector('rect')).toHaveAttribute('width', '80');
  pointer(layer, 'pointerup', 100, 60);
  await committed(1);
  expect(layer.querySelector('rect')).toBeNull();
  expect(readAnnotations(documentStore.getState().doc!, 0)[0]!.rect).toEqual({
    left: 10,
    right: 50,
    top: 832,
    bottom: 812,
  });
  flushSync(() => viewStore.getState().setTool('ink'));
  pointer(layer, 'pointerdown', 20, 20);
  pointer(layer, 'pointermove', 30, 40);
  expect(layer.querySelector('polyline')).toHaveAttribute('points', '20,20 30,40');
  pointer(layer, 'pointerup', 30, 40);
  await committed(2);
  flushSync(() => viewStore.getState().setTool('polygon'));
  for (const [x, y] of [
    [20, 20],
    [60, 20],
    [60, 80],
  ])
    pointer(layer, 'pointerdown', x!, y!);
  flushSync(() => fireEvent.keyDown(layer, { key: 'Enter' }));
  await committed(3);
  expect(readAnnotations(documentStore.getState().doc!, 0).map((a) => a.subtype)).toEqual([
    ANNOT.SQUARE,
    ANNOT.INK,
    ANNOT.POLYGON,
  ]);
  pointer(layer, 'pointerdown', 10, 10);
  pointer(layer, 'pointermove', 20, 20);
  flushSync(() => fireEvent.keyDown(layer, { key: 'Escape' }));
  expect(layer.querySelector('polyline')).toBeNull();
  expect(await undoDocumentOp()).toBe(true);
  expect(readAnnotations(documentStore.getState().doc!, 0)).toHaveLength(2);
});

it('PDF form choices and text drafts retain their values through field refreshes', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  for (const [index, type, value, flags] of [
    [0, FIELD.TEXTFIELD, 'Draft', FIELD_FLAG.MULTILINE],
    [1, FIELD.COMBOBOX, 'Beta', 0],
    [2, FIELD.LISTBOX, 'Alpha', FIELD_FLAG.MULTISELECT],
  ] as const)
    createField(doc, 0, {
      type,
      name: `field${index}`,
      value,
      flags,
      options: ['Alpha', 'Beta', 'Gamma'],
      rect: { left: 10, bottom: 600 - index * 100, right: 200, top: 680 - index * 100 },
    });
  await open(doc.save());
  doc.dispose();
  const props = createComponentProps({ pageIndex: 0, zoom: 1, revision: 0, design: false });
  const view = renderSvelte(FormLayer, props);
  const text = view.getByTestId('fill-0-0');
  expect(text).toHaveValue('Draft');
  const combo = view.getByTestId('fill-0-1');
  expect(combo).toHaveValue('Beta');
  const list = view.getByTestId('fill-0-2') as HTMLSelectElement;
  expect(Array.from(list.selectedOptions, (o) => o.value)).toEqual(['Alpha']);
  fireEvent.input(text, { target: { value: 'New draft' } });
  fireEvent.change(combo, { target: { value: 'Gamma' } });
  await committed(1);
  expect(text).toHaveValue('New draft');
  expect(combo).toHaveValue('Gamma');
  fireEvent.blur(text);
  await committed(2);
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  expect(allFields(saved).map(({ field }) => field.value)).toEqual(['New draft', 'Gamma', 'Alpha']);
  saved.dispose();
  const savedValues = async () => {
    const reopened = await PdfDocument.open(documentStore.getState().file!.bytes);
    try {
      return allFields(reopened).map(({ field }) => field.value);
    } finally {
      reopened.dispose();
    }
  };
  // Undo takes the typed text back out of the field and the file; Redo puts it back.
  expect(await undoDocumentOp()).toBe(true);
  await committed(1);
  await waitFor(() => expect(view.getByTestId('fill-0-0')).toHaveValue('Draft'));
  expect(await savedValues()).toEqual(['Draft', 'Gamma', 'Alpha']);
  expect(await redoDocumentOp()).toBe(true);
  await committed(2);
  await waitFor(() => expect(view.getByTestId('fill-0-0')).toHaveValue('New draft'));
  expect(await savedValues()).toEqual(['New draft', 'Gamma', 'Alpha']);
  flushSync(() => {
    props.design = true;
  });
  const field = view.getByTestId('field-0-0');
  pointer(field, 'pointerdown', 10, 162);
  pointer(field, 'pointermove', 30, 182);
  pointer(field, 'pointerup', 30, 182);
  await committed(3);
  expect(field).toHaveStyle({ left: '30px', top: '182px' });
  const handle = field.querySelector<HTMLElement>('span[style*="se-resize"]')!;
  pointer(handle, 'pointerdown', 220, 262);
  pointer(handle, 'pointermove', 240, 282);
  pointer(handle, 'pointerup', 240, 282);
  await committed(4);
  expect(field).toHaveStyle({ width: '210px', height: '100px' });
});

it('an editable drop-down takes typed text and offers its choices', async () => {
  const doc = await PdfDocument.open(await makeFixture('blank'));
  createField(doc, 0, {
    type: FIELD.COMBOBOX,
    name: 'country',
    value: 'Alpha',
    flags: FIELD_FLAG.EDIT,
    options: ['Alpha', 'Beta'],
    rect: { left: 10, bottom: 600, right: 200, top: 620 },
  });
  await open(doc.save());
  doc.dispose();
  const props = createComponentProps({ pageIndex: 0, zoom: 1, revision: 0, design: false });
  const view = renderSvelte(FormLayer, props);
  const combo = view.getByTestId('fill-0-0') as HTMLInputElement;
  expect(combo).toHaveValue('Alpha');
  expect(Array.from(combo.list!.options, (option) => option.value)).toEqual(['Alpha', 'Beta']);
  fireEvent.input(combo, { target: { value: 'Something else' } });
  fireEvent.blur(combo);
  await committed(1);
  const saved = await PdfDocument.open(documentStore.getState().file!.bytes);
  expect(allFields(saved)[0]!.field.value).toBe('Something else');
  saved.dispose();
});
