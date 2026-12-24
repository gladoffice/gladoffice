// SPDX-License-Identifier: Apache-2.0
// docs/spec/office-hidden-data.md, Pictures in PDF, HTML and SVG exports
import { afterEach, expect, it, vi } from 'vitest';
import { decodeImageForEmbed } from '@/engine/text/util/imagePicking';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("an inserted photo's camera data is cut before it is embedded", async () => {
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
  const note = [...new TextEncoder().encode('CAMERA-DATA')];
  const head = [0xff, 0xd8];
  const scan = [0xff, 0xda, 0, 2, 0xff, 0xd9];
  const file = new File(
    [new Uint8Array([...head, 0xff, 0xfe, 0, note.length + 2, ...note, ...scan])],
    'photo.jpg',
    { type: 'image/jpeg' },
  );
  expect([...(await decodeImageForEmbed(file)).jpegBytes!]).toEqual([...head, ...scan]);
});
