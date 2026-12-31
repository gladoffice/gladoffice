// SPDX-License-Identifier: Apache-2.0
/**
 * The picture formats Node has no codec for (JPEG, lossy WebP, BMP and AVIF in; JPEG and
 * lossy WebP out), run by the image editor's own canvas code (`drawnPixels`,
 * `canvasEncode`: @gladoffice/image-editor/formats/canvas-codec) in the local Chrome,
 * Chromium or Edge the `render` path uses (formats/diagrams.ts). docs/spec/image-editor.md,
 * AI → CLI and MCP. The browser starts on the first picture and closes with `close`;
 * pictures cross as PNG in base64 chunks of 4 MB, under any DevTools message limit.
 */
import { PNG } from 'pngjs'
import { canvasEncode, drawnPixels } from '@gladoffice/image-editor/formats/canvas-codec'
import type { Pixels } from '@gladoffice/image-editor/pixels'
import { CliError, EXIT, unavailable, BROWSER_INSTALL_HINT } from '../result'
import { DiagramBrowser, findBrowser } from './diagrams'

/** base64 characters a DevTools message carries */
const CHUNK = 4 * 1024 * 1024

/** what to do when no browser is found */
const NO_BROWSER_NEXT =
  'install Chrome, Chromium or Edge (or set CHROME_PATH to one), or open the picture in the GladOffice app; without a browser the command line reads PNG, PSD, .gladimage, TIFF, TGA and GIF and writes PNG, lossless WebP (--lossless), GIF, TIFF, PSD, .gladimage, TGA, BMP and AVIF'

export interface PictureBrowser {
  /** a picture the browser opens (JPEG, WebP, BMP, AVIF) as pixels, or an SVG with `svg`; drawn at most `maxSide` px a side */
  decode(
    bytes: Uint8Array,
    what: string,
    size?: { maxSide: number; svg?: boolean },
  ): Promise<Pixels>
  /** pixels as JPEG or lossy WebP, `quality` 1–100 */
  encode(p: Pixels, type: 'image/jpeg' | 'image/webp', quality: number): Promise<Uint8Array>
  close(): Promise<void>
}

type Page = Pick<DiagramBrowser, 'evaluate' | 'close' | 'limit'>

/** the page's functions, by their source (they name nothing outside themselves) */
const PAGE = `const drawnPixels = ${drawnPixels.toString()};
const canvasEncode = ${canvasEncode.toString()};
const takeBytes = () => { const s = globalThis.gladofficeIn.join(''); globalThis.gladofficeIn = []; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) };
const keepBytes = async (blob) => { globalThis.gladofficeOut = new Uint8Array(await blob.arrayBuffer()); return globalThis.gladofficeOut.length };`

export function pictureBrowser(
  env: NodeJS.ProcessEnv,
  find: () => string | null = () => findBrowser(env),
  launch: (executable: string) => Promise<Page> = (executable) =>
    DiagramBrowser.launch(executable, async () => ''),
): PictureBrowser {
  let page: Promise<Page> | undefined
  const open = (what: string): Promise<Page> => {
    if (!page) {
      const executable = find()
      if (!executable)
        throw unavailable(
          `${what} needs the browser's picture codec, and no Chrome, Chromium or Edge was found`,
          'browser',
          { suggestion: NO_BROWSER_NEXT, install_hint: BROWSER_INSTALL_HINT },
        )
      page = launch(executable)
      page.catch(() => undefined)
    }
    return page.catch((error: unknown) => {
      throw new CliError(
        EXIT.conversion,
        `${what}: the local browser did not start (${message(error)})`,
        undefined,
        {
          reason: 'conversion_failed',
          suggestion: NO_BROWSER_NEXT,
        },
      )
    })
  }
  /** `bytes` into the page, then `script` (an async expression that ends with keepBytes), and its bytes back */
  const run = async (
    what: string,
    bytes: Uint8Array,
    script: string,
    reason: 'invalid_file' | 'conversion_failed',
  ): Promise<Uint8Array> => {
    const browser = await open(what)
    try {
      const text = Buffer.from(bytes).toString('base64')
      await browser.evaluate('globalThis.gladofficeIn = []')
      for (let at = 0; at < text.length; at += CHUNK)
        await browser.evaluate(
          `globalThis.gladofficeIn.push(${JSON.stringify(text.slice(at, at + CHUNK))})`,
        )
      const size = (await browser.limit(
        browser.evaluate(`(async () => { ${PAGE}\n${script} })()`),
        120_000,
      )) as number
      const parts: Buffer[] = []
      for (let at = 0; at < size; at += (CHUNK / 4) * 3)
        parts.push(
          Buffer.from(
            (await browser.evaluate(
              `(() => { const u = globalThis.gladofficeOut.subarray(${at}, ${at + (CHUNK / 4) * 3}); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s) })()`,
            )) as string,
            'base64',
          ),
        )
      return new Uint8Array(Buffer.concat(parts))
    } catch (error) {
      if (error instanceof CliError) throw error
      throw new CliError(
        reason === 'invalid_file' ? EXIT.file : EXIT.conversion,
        `${what}: ${message(error)}`,
        undefined,
        { reason },
      )
    }
  }
  return {
    async decode(bytes, what, size) {
      // an SVG draws through an image element only, at 512 px a side it does not give, scaled
      // down to the editor's largest side, as the app's codec draws it (codec.ts)
      const png = await run(
        `reading ${what}`,
        bytes,
        size?.svg
          ? `const url = URL.createObjectURL(new Blob([takeBytes()], { type: 'image/svg+xml' }));
const img = new Image();
img.src = url;
await img.decode();
URL.revokeObjectURL(url);
const w = img.naturalWidth || 512, h = img.naturalHeight || 512, k = Math.min(1, ${size.maxSide} / Math.max(w, h));
return keepBytes(await canvasEncode(drawnPixels(img, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))), 'image/png'))`
          : `const bitmap = await createImageBitmap(new Blob([takeBytes()]));
const k = Math.min(1, ${size?.maxSide ?? 'Infinity'} / Math.max(bitmap.width, bitmap.height));
const p = drawnPixels(bitmap, Math.max(1, Math.round(bitmap.width * k)), Math.max(1, Math.round(bitmap.height * k)));
bitmap.close();
return keepBytes(await canvasEncode(p, 'image/png'))`,
        'invalid_file',
      )
      const read = PNG.sync.read(Buffer.from(png))
      return {
        width: read.width,
        height: read.height,
        data: new Uint8ClampedArray(read.data.buffer, read.data.byteOffset, read.data.length),
      }
    },
    async encode(p, type, quality) {
      const png = new PNG({ width: p.width, height: p.height })
      png.data = Buffer.from(p.data.buffer, p.data.byteOffset, p.data.length)
      return run(
        `writing ${type === 'image/jpeg' ? 'JPEG' : 'WebP'}`,
        // a fast deflate: the PNG only crosses to the browser (pngjs takes the option; its types do not say so)
        new Uint8Array(
          (PNG.sync.write as (png: PNG, options: { deflateLevel: number }) => Buffer)(png, {
            deflateLevel: 1,
          }),
        ),
        `const bitmap = await createImageBitmap(new Blob([takeBytes()], { type: 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
const p = drawnPixels(bitmap, bitmap.width, bitmap.height);
bitmap.close();
const blob = await canvasEncode(p, ${JSON.stringify(type)}, ${JSON.stringify(quality)});
if (blob.type !== ${JSON.stringify(type)}) throw new Error('the browser wrote ' + (blob.type || 'no picture') + ' for ${type}');
return keepBytes(blob)`,
        'conversion_failed',
      )
    },
    async close() {
      await page?.then((open) => open.close()).catch(() => undefined)
    },
  }
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
