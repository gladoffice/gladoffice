// SPDX-License-Identifier: Apache-2.0
// Batch convert's PDF → JPEG: Convert › To Images › JPEG without its dialog
// (docs/spec/conversions.md 10.7).
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { flushSync } from 'svelte';
import { unzipSync } from 'fflate';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { documentStore } from '@/app/stores/documentStore';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));
// jsdom has no canvas encoder: record what the JPEG encoder is given and answer a JPEG header
const encoder = vi.hoisted(() => ({
  calls: [] as { width: number; height: number; quality: number }[],
  available: true,
}));
vi.mock('@/engine/text/util/jpegEncoder', () => ({
  encodeJpegInBrowser: async (
    _rgba: Uint8Array,
    width: number,
    height: number,
    quality: number,
  ) => {
    encoder.calls.push({ width, height, quality });
    return encoder.available ? new Uint8Array([0xff, 0xd8, 0xff, 0xd9]) : null;
  },
}));

const SOURCE = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
  encoder.calls = [];
  encoder.available = true;
});

async function open() {
  const file: OfficeFile = {
    id: 'source-id',
    name: 'source.pdf',
    bytes: SOURCE,
    mimeType: 'application/pdf',
    lastModified: 0,
  };
  const context: EditorContext = {
    file,
    platform: { files: { save: vi.fn(), export: vi.fn() } } as unknown as EditorContext['platform'],
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
  };
  handle = await mountEditor(document.createElement('div'), context);
}

it('the PDF editor exports every page as JPEG in one zip without its dialog', async () => {
  await open();
  expect(handle!.exportFormats!().find((format) => format.id === 'jpeg')).toEqual({
    id: 'jpeg',
    extensions: ['jpg'],
    mimeType: 'application/zip',
  });
  const progress = vi.fn();
  const file = await handle!.exportAs!('jpeg', { onProgress: progress });
  const pages = documentStore.getState().pages.length;
  expect(file).toMatchObject({ name: 'source-jpg.zip', mimeType: 'application/zip' });
  const entries = unzipSync(file.bytes);
  // one JPEG per page, zipped even for a one-page PDF
  expect(Object.keys(entries)).toEqual(
    Array.from({ length: pages }, (_, index) => `source-${index + 1}.jpg`),
  );
  for (const bytes of Object.values(entries)) expect([...bytes.slice(0, 2)]).toEqual([0xff, 0xd8]);
  expect(progress.mock.calls.map(([call]) => call)).toEqual(
    Array.from({ length: pages }, (_, index) => ({ done: index + 1, total: pages })),
  );
  // the `images` defaults: quality 92, scale 2 (144 dpi)
  expect(encoder.calls.map((call) => call.quality)).toEqual(Array(pages).fill(92));
});

it('the PDF JPEG export takes the quality and scale settings', async () => {
  await open();
  await handle!.exportAs!('jpeg', { settings: { quality: 40, scale: 1 } });
  const [single] = encoder.calls;
  encoder.calls = [];
  await handle!.exportAs!('jpeg', { settings: { quality: 70, scale: 3 } });
  const [triple] = encoder.calls;
  expect(single!.quality).toBe(40);
  expect(triple!.quality).toBe(70);
  // dpi = 72 × scale: three times the pixels across
  expect(Math.abs(triple!.width - 3 * single!.width)).toBeLessThanOrEqual(3);
  expect(Math.abs(triple!.height - 3 * single!.height)).toBeLessThanOrEqual(3);
  // a value outside the choices takes the start value
  encoder.calls = [];
  await handle!.exportAs!('jpeg', { settings: { quality: 400, scale: 5 } });
  expect(encoder.calls[0]!.quality).toBe(92);
  expect(Math.abs(encoder.calls[0]!.width - 2 * single!.width)).toBeLessThanOrEqual(2);
});

it('the PDF JPEG export fails clearly when the browser cannot encode JPEG', async () => {
  await open();
  encoder.available = false;
  await expect(handle!.exportAs!('jpeg')).rejects.toThrow(
    'This browser cannot encode JPEG pictures.',
  );
});
