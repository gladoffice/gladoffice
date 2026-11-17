// SPDX-License-Identifier: Apache-2.0
// Built-in stamps and the custom image stamp, chosen in the Review ribbon and placed on the page.
import '../engine/helpers/pdfium';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, waitFor } from '@testing-library/dom';
import { flushSync } from 'svelte';
import { renderSvelte, cleanupSvelte } from './svelte-render';
import ReviewTab from '@/app/components/ribbon/tabs/ReviewTab.svelte';
import DrawLayer from '@/app/components/stage/DrawLayer.svelte';
import { makeFixture } from '../engine/helpers/fixtures';
import { PdfDocument } from '@/engine/pdfium/document';
import { ANNOT, readAnnotations, type AnnotationInfo } from '@/engine/pdfium/annots';
import { documentStore } from '@/app/stores/documentStore';
import { viewStore } from '@/app/stores/viewStore';
import { BUILTIN_STAMPS, annotationStore } from '@/app/stores/annotationStore';
import { historyStore } from '@/app/stores/historyStore';
import { blocked, undoDocumentOp } from '@/app/document/runDocumentOp';
import { initI18n, changeLanguage, i18next } from '@/app/i18n';

const picking = vi.hoisted(() => ({
  pickImageFile: vi.fn<() => Promise<File | null>>(),
  decodeImageForEmbed: vi.fn(),
}));
vi.mock('@/engine/text/util/imagePicking', () => picking);

const H = 842;

beforeEach(async () => {
  await initI18n();
  await changeLanguage('en');
  viewStore.getState().setTool('hand');
  annotationStore.getState().setStamp(BUILTIN_STAMPS[0]!);
  await documentStore
    .getState()
    .openBytes({ name: 'stamps.pdf', bytes: await makeFixture('blank') });
});
afterEach(async () => {
  await cleanupSvelte();
  documentStore.getState().close();
  annotationStore.getState().setStamp(BUILTIN_STAMPS[0]!);
  vi.clearAllMocks();
});

async function committed(count: number) {
  await waitFor(() => {
    expect(historyStore.getState().past).toHaveLength(count);
    expect(blocked()).toBe(false);
  });
  flushSync();
}
function drawLayer() {
  return renderSvelte(DrawLayer, { pageIndex: 0, zoom: 1 }).getByTestId('draw-layer-0');
}
function place(layer: HTMLElement, x: number, y: number) {
  layer.setPointerCapture = vi.fn();
  flushSync(() =>
    fireEvent(
      layer,
      new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: x, clientY: y }),
    ),
  );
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

it('every built-in stamp chosen from the Review menu is placed centred on the click', async () => {
  const ribbon = renderSvelte(ReviewTab, {});
  const layer = drawLayer();
  for (const [i, stamp] of BUILTIN_STAMPS.entries()) {
    fireEvent.click(ribbon.getByTestId('tool-stamp'));
    flushSync();
    fireEvent.click(await ribbon.findByRole('menuitem', { name: i18next.t(stamp.labelKey!) }));
    flushSync();
    expect(viewStore.getState().tool).toBe('stamp');
    expect(annotationStore.getState().stamp).toBe(stamp);
    expect(ribbon.getByTestId('tool-stamp')).toHaveTextContent(i18next.t(stamp.labelKey!));
    place(layer, 150, 100 + i * 60);
    await committed(i + 1);
  }
  const list = await saved();
  expect(list).toHaveLength(BUILTIN_STAMPS.length);
  for (const [i, stamp] of BUILTIN_STAMPS.entries()) {
    const placed = list[i]!;
    expect(placed.subtype).toBe(ANNOT.STAMP);
    expect(placed.iconName).toBe(`#${stamp.text!.replace(/\s+/g, '')}`);
    expect(placed.hasAppearance).toBe(true);
    expect((placed.rect.left + placed.rect.right) / 2).toBeCloseTo(150, 0);
    expect((placed.rect.top + placed.rect.bottom) / 2).toBeCloseTo(H - (100 + i * 60), 0);
    expect(placed.rect.right - placed.rect.left).toBeCloseTo(180, 0);
  }
  expect(await undoDocumentOp()).toBe(true);
  expect(live()).toHaveLength(BUILTIN_STAMPS.length - 1);
});

it('Custom stamp from image decodes the picked file, labels it and places an image stamp', async () => {
  const rgba = new Uint8Array(4 * 4 * 2).fill(200);
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
  picking.pickImageFile.mockResolvedValueOnce(new File([jpeg], 'logo.jpg', { type: 'image/jpeg' }));
  picking.decodeImageForEmbed.mockResolvedValueOnce({
    decoded: { rgba, width: 4, height: 2 },
    jpegBytes: jpeg,
  });
  const ribbon = renderSvelte(ReviewTab, {});
  fireEvent.click(ribbon.getByTestId('tool-stamp'));
  flushSync();
  fireEvent.click(await ribbon.findByRole('menuitem', { name: 'Custom stamp from image…' }));
  await waitFor(() => expect(viewStore.getState().tool).toBe('stamp'));
  flushSync();
  expect(picking.decodeImageForEmbed).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ name: 'logo.jpg' }),
  );
  expect(annotationStore.getState().stamp).toEqual({
    kind: 'image',
    image: { rgba, width: 4, height: 2, jpeg },
    label: 'logo.jpg',
  });
  expect(ribbon.getByTestId('tool-stamp')).toHaveTextContent('logo.jpg');

  // Place the decoded pixels (the stand-in JPEG bytes above are not a real JPEG).
  annotationStore.getState().setStamp({
    kind: 'image',
    image: { rgba, width: 4, height: 2 },
    label: 'logo.png',
  });
  place(drawLayer(), 200, 200);
  await committed(1);
  const [stamp] = await saved();
  expect(stamp!.subtype).toBe(ANNOT.STAMP);
  expect(stamp!.iconName).toBe('#Image');
  const width = stamp!.rect.right - stamp!.rect.left;
  expect((stamp!.rect.top - stamp!.rect.bottom) / width).toBeCloseTo(0.5, 2);
  expect((stamp!.rect.left + stamp!.rect.right) / 2).toBeCloseTo(200, 0);

  // A cancelled picker changes nothing.
  picking.pickImageFile.mockResolvedValueOnce(null);
  viewStore.getState().setTool('hand');
  fireEvent.click(ribbon.getByTestId('tool-stamp'));
  flushSync();
  fireEvent.click(await ribbon.findByRole('menuitem', { name: 'Custom stamp from image…' }));
  await waitFor(() => expect(picking.pickImageFile).toHaveBeenCalledTimes(2));
  expect(viewStore.getState().tool).toBe('hand');
  expect(annotationStore.getState().stamp.label).toBe('logo.png');
});
