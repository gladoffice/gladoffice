// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { loadRegionalFont } from '@/engine/fonts/fallback';
import { setRegionalFontSource } from '@/engine/text/config';
import { sha256Hex } from '@/engine/text/util/sha256';

const bytes = new Uint8Array(readFileSync('tests/fixtures/fonts/NotoSansSC-Test.ttf'));
const url = 'https://gladoffice.test/fonts/cjk.ttf';
const sha256 = sha256Hex(bytes);
afterEach(() => vi.unstubAllGlobals());

function storage() {
  const programs = new Map<string, Uint8Array>();
  return {
    programs,
    cache: {
      get: vi.fn(async (key: string) => programs.get(key)),
      put: vi.fn(async (key: string, value: Uint8Array) => {
        programs.set(key, value);
      }),
      delete: vi.fn(async (key: string) => {
        programs.delete(key);
      }),
    },
  };
}

it('PDF font storage reuses validated programs across editor instances', async () => {
  const { cache } = storage();
  const fetch = vi.fn(async () => new Response(bytes));
  vi.stubGlobal('fetch', fetch);
  setRegionalFontSource('SC', { url, sha256, cache });
  expect((await loadRegionalFont('SC'))?.bytes).toEqual(bytes);
  expect(cache.put).toHaveBeenCalledTimes(1);
  fetch.mockRejectedValue(new Error('offline'));
  setRegionalFontSource('SC', { url, sha256, cache });
  expect((await loadRegionalFont('SC'))?.bytes).toEqual(bytes);
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('PDF font storage rejects corrupt bytes and tolerates storage failures', async () => {
  const { cache, programs } = storage();
  programs.set(url, new Uint8Array([0, 1, 2]));
  const fetch = vi.fn(async () => new Response(bytes));
  vi.stubGlobal('fetch', fetch);
  setRegionalFontSource('SC', { url, sha256, cache });
  expect((await loadRegionalFont('SC'))?.bytes).toEqual(bytes);
  expect(cache.delete).toHaveBeenCalledWith(url);
  cache.get.mockRejectedValue(new Error('storage unavailable'));
  cache.put.mockRejectedValue(new Error('quota exceeded'));
  setRegionalFontSource('SC', { url, sha256, cache });
  expect((await loadRegionalFont('SC'))?.bytes).toEqual(bytes);
  expect(fetch).toHaveBeenCalledTimes(2);
});
