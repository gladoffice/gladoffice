// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { deflateSync, inflateSync } from 'node:zlib';
import { encodeRgbaAsPng } from '@/engine/text/util/externalImageEdit';

const PIXELS = {
  rgba: new Uint8Array([1, 2, 3, 255, 4, 5, 6, 255, 7, 8, 9, 255, 10, 11, 12, 255]),
  width: 2,
  height: 2,
};

function pngChunkBody(png: Uint8Array, type: string): Uint8Array | null {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let at = 8;
  while (at + 8 <= png.length) {
    const length = view.getUint32(at);
    const name = String.fromCharCode(...png.subarray(at + 4, at + 8));
    if (name === type) return png.subarray(at + 8, at + 8 + length);
    at += 12 + length;
  }
  return null;
}

/** Expected PNG raw stream: one zero filter byte in front of every RGBA row. */
function filteredScanlines(): Uint8Array {
  return new Uint8Array([0, 1, 2, 3, 255, 4, 5, 6, 255, 0, 7, 8, 9, 255, 10, 11, 12, 255]);
}

class FakeCompressionStream {
  readable: {
    getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> };
  };
  writable: {
    getWriter(): {
      write(chunk: Uint8Array): Promise<void>;
      close(): Promise<void>;
    };
  };

  constructor(_format: string) {
    const parts: Uint8Array[] = [];
    let resolveClosed = (): void => {};
    const closed = new Promise<void>((resolve) => {
      resolveClosed = resolve;
    });
    let sent = false;
    this.writable = {
      getWriter: () => ({
        write: async (chunk: Uint8Array) => {
          parts.push(chunk);
        },
        close: async () => {
          resolveClosed();
        },
      }),
    };
    this.readable = {
      getReader: () => ({
        read: async (): Promise<{ done: boolean; value?: Uint8Array }> => {
          await closed;
          if (sent) return { done: true };
          sent = true;
          return { done: false, value: deflateSync(Buffer.concat(parts)) };
        },
      }),
    };
  }
}

describe('encodeRgbaAsPng', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('writes a valid RGBA PNG using stored blocks when CompressionStream is absent', async () => {
    vi.stubGlobal('CompressionStream', undefined);
    const png = await encodeRgbaAsPng(PIXELS);

    expect(Array.from(png.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const ihdr = pngChunkBody(png, 'IHDR');
    expect(ihdr && Array.from(ihdr)).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 8, 6, 0, 0, 0]);
    const idat = pngChunkBody(png, 'IDAT');
    expect(idat).not.toBeNull();
    expect(Array.from(inflateSync(Buffer.from(idat ?? new Uint8Array())))).toEqual(
      Array.from(filteredScanlines()),
    );
  });

  it('compresses through CompressionStream when the browser has one', async () => {
    vi.stubGlobal('CompressionStream', FakeCompressionStream);
    const png = await encodeRgbaAsPng(PIXELS);

    const idat = pngChunkBody(png, 'IDAT');
    expect(Array.from(inflateSync(Buffer.from(idat ?? new Uint8Array())))).toEqual(
      Array.from(filteredScanlines()),
    );
  });
});
