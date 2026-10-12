// SPDX-License-Identifier: Apache-2.0
/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { setSubsetWasmSource } from '@/engine/text/config';

// paths, not URL objects: under jsdom the global URL is not Node's
const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const REPO = join(APP, '..', '..');

/** A font of the repository: the metric-compatible Office faces in packages/ui. */
export const repoFont = (file: string) =>
  new Uint8Array(readFileSync(join(REPO, 'packages', 'ui', 'src', 'fonts', file)));

/** harfbuzz-subset.wasm, read from the workspace: the engine's own subsetter. */
export function configureSubsetWasm(): void {
  const wasm = join(REPO, 'node_modules', 'harfbuzzjs', 'dist', 'harfbuzz-subset.wasm');
  setSubsetWasmSource(async () => readFileSync(wasm));
}

/**
 * Serve our own origin from the working tree, as the browser would: the GladOffice font
 * files (`/@fs/...` under Vitest), the app's assets and the subsetter's wasm. Returns
 * the requested URLs.
 */
export function serveOwnOrigin(): string[] {
  const requested: string[] = [];
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = String(input);
    requested.push(url);
    const served = url.replace(/^https?:\/\/[^/]+/, '').split('?')[0]!;
    const path = url.startsWith('file:')
      ? fileURLToPath(url)
      : served.startsWith('/@fs/')
        ? served.slice('/@fs'.length)
        : join(APP, served);
    try {
      return new Response(readFileSync(path));
    } catch {
      return new Response(null, { status: 404 });
    }
  });
  return requested;
}

/**
 * Load the font package and its URL table (thousands of files Vitest transforms one by
 * one) before the tests, so their own time is the subsetting.
 */
export async function loadFontPackage(): Promise<void> {
  await import('@gladoffice/fonts');
  await import('@gladoffice/fonts/urls');
}
