// SPDX-License-Identifier: Apache-2.0
// docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';
import { encodeJpegInBrowser } from '@/engine/text/util/jpegEncoder';

vi.mock('@/engine/text/util/jpegEncoder', () => ({
  encodeJpegInBrowser: vi.fn(async () => new Uint8Array([1, 2, 3])),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(encodeJpegInBrowser).mockClear();
});

const note = [...new TextEncoder().encode('CAMERA-DATA')];
const head = [0xff, 0xd8];
const comment = [0xff, 0xfe, 0, note.length + 2, ...note];
const scan = [0xff, 0xda, 0, 2, 0xff, 0xd9];
const jpeg = (...bytes: number[]) =>
  new File([new Uint8Array([...head, ...bytes, ...scan])], 'photo.jpg', { type: 'image/jpeg' });

beforeEach(() => {
  class Picture {
    naturalWidth = 1;
    naturalHeight = 1;
    onload = () => {};
    set src(_: string) {
      queueMicrotask(() => this.onload());
    }
  }
  vi.stubGlobal('Image', Picture);
  URL.createObjectURL ??= () => '';
  URL.revokeObjectURL ??= () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage() {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  } as never);
});

it("an inserted photo's camera data is cut before it is embedded", async () => {
  const { jpegBytes } = await decodeImageForEmbed(jpeg(...comment));
  expect([...jpegBytes!]).toEqual([...head, ...scan]);
  expect(encodeJpegInBrowser).not.toHaveBeenCalled();
});

it('a photo the camera turned is embedded upright, as it is seen', async () => {
  const exif = [0xff, 0xe1, 0, 34, ...new TextEncoder().encode('Exif\0\0MM\0*'), 0, 0, 0, 8, 0, 1];
  const orientation = [1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  const { decoded, jpegBytes } = await decodeImageForEmbed(jpeg(...exif, ...orientation));
  expect(encodeJpegInBrowser).toHaveBeenCalledWith(decoded.rgba, 1, 1, 95);
  expect([...jpegBytes!]).toEqual([1, 2, 3]);
});
