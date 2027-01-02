// SPDX-License-Identifier: Apache-2.0
import { trustedHtml } from '@gladoffice/platform/trusted-types';
import html2canvas from 'html2canvas';
import { PdfDocument } from '../../pdfium/document';
import { createBlankDocument, A4, LETTER } from '../../pdfium/create';
import { insertBlankPage } from '../../pdfium/pages';
import { createImageObject, generateContent, insertObject } from '../../pdfium/objects';
import { htmlDocument, sanitizeHtml } from './sanitize';
import { yieldToMain } from '@gladoffice/platform/yield-to-main';
import { untilAborted } from '@gladoffice/platform/worker-task';
import { escapeMarkup } from '@gladoffice/platform/escape';
interface HtmlOptions {
  pageSize: 'a4' | 'letter';
  margin: number;
  signal?: AbortSignal;
  onProgress?: (page: number, total: number) => void;
}
interface Slice {
  start: number;
  height: number;
}
/** Keep text lines and ordinary images/rows together where they fit on a page. */
export function pageSlices(
  height: number,
  pageHeight: number,
  avoid: { top: number; bottom: number }[],
  breaks: number[],
): Slice[] {
  if (!Number.isFinite(height) || height <= 0 || height > pageHeight * 100)
    throw new Error('HTML must fit within 100 pages');
  const output: Slice[] = [];
  let start = 0;
  while (start < height - 0.01) {
    let end = Math.min(height, start + pageHeight);
    const forced = breaks.filter((v) => v > start + 0.5 && v < end).sort((a, b) => a - b)[0];
    if (forced !== undefined) end = forced;
    else {
      // Repeat because moving a break above one line can intersect another column.
      for (let i = 0; i < 20; i++) {
        const top = avoid
          .filter(
            (r) =>
              r.top < end - 0.1 &&
              r.bottom > end + 0.1 &&
              r.top > start + 1 &&
              r.bottom - r.top <= pageHeight,
          )
          .reduce((v, r) => Math.min(v, r.top), end);
        if (top === end) break;
        end = top;
      }
    }
    output.push({ start, height: end - start });
    start = end;
    if (output.length > 100) throw new Error('HTML must fit within 100 pages');
  }
  return output;
}
/**
 * A text file as the HTML `htmlToPdf` lays out: Markdown through marked, plain text as it
 * is (its lines kept), HTML unchanged. Add files and the CLI's `convert` call this.
 */
export async function layoutHtml(
  text: string,
  kind: 'html' | 'markdown' | 'text',
): Promise<string> {
  if (kind === 'markdown') {
    const { marked } = await import('marked');
    return marked.parse(text, { async: true });
  }
  if (kind === 'text')
    return `<div style="white-space:pre-wrap;overflow-wrap:anywhere;font-family:monospace">${escapeMarkup(text)}</div>`;
  return text;
}

/** The layout frame's sandbox: its DOM readable by the renderer, no script in it. */
export const HTML_FRAME_SANDBOX = 'allow-same-origin';

/**
 * WebKit dispatches no event to any listener on a node of a document whose scripts are
 * disabled, so in the layout frame html2canvas never hears its clone frame load, nor the
 * clone's pictures, and waits forever. This page calls those handlers once the clone is
 * ready; where the events do fire (Chromium) html2canvas has already cleared them.
 */
export function driveCloneLoad(source: Document): () => void {
  const timer = setInterval(() => {
    for (const container of source.querySelectorAll<HTMLIFrameElement>(
      'iframe.html2canvas-container',
    )) {
      const clone = container.contentDocument;
      if (clone?.readyState !== 'complete' || !clone.body?.childNodes.length) continue;
      container.onload?.call(container, new Event('load'));
      for (const img of clone.images) if (img.complete) img.onload?.call(img, new Event('load'));
    }
  }, 50);
  return () => clearInterval(timer);
}

export async function htmlToPdf(html: string, options: HtmlOptions): Promise<Uint8Array> {
  const size = options.pageSize === 'letter' ? LETTER : A4,
    margin = options.margin;
  if (!Number.isFinite(margin) || margin < 0 || margin > Math.min(size.width, size.height) / 4)
    throw new Error('Invalid page margin');
  options.signal?.throwIfAborted();
  const clean = sanitizeHtml(html),
    cssWidth = ((size.width - margin * 2) * 4) / 3,
    cssHeight = ((size.height - margin * 2) * 4) / 3;
  const frame = document.createElement('iframe');
  // No scripts run in the frame (AGENTS.md, Outside content): the renderer reads its DOM
  // from this page, which allow-same-origin permits; htmlDocument's CSP fetches nothing.
  frame.setAttribute('sandbox', HTML_FRAME_SANDBOX);
  frame.setAttribute('aria-hidden', 'true');
  frame.style.cssText = `position:fixed;left:-100000px;top:0;width:${cssWidth}px;height:${cssHeight}px;border:0;pointer-events:none`;
  let doc: PdfDocument | undefined,
    stopDriving = () => {};
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('HTML preview timed out')), 15_000);
      frame.onload = () => {
        clearTimeout(timer);
        resolve();
      };
      frame.onerror = () => {
        clearTimeout(timer);
        reject(new Error('Cannot render HTML'));
      };
      frame.srcdoc = trustedHtml(htmlDocument(clean));
      document.body.append(frame);
    });
    options.signal?.throwIfAborted();
    const source = frame.contentDocument!;
    // WebKit can report the load while the frame has no width yet: a letter a line then
    source.documentElement.style.width = `${cssWidth}px`;
    await Promise.all(Array.from(source.images).map((img) => img.decode().catch(() => {})));
    await source.fonts.ready;
    const body = source.body,
      height = Math.max(1, body.scrollHeight, body.getBoundingClientRect().height);
    const origin = body.getBoundingClientRect().top,
      avoid: { top: number; bottom: number }[] = [],
      breaks: number[] = [];
    const walker = source.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    let node: Node | null,
      texts = 0;
    while ((node = walker.nextNode())) {
      if (++texts > 30_000) throw new Error('HTML input has too much text');
      if (node.parentElement?.closest('style') || !node.textContent?.trim()) continue;
      const range = source.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects())
        avoid.push({ top: rect.top - origin, bottom: rect.bottom - origin });
    }
    for (const element of body.querySelectorAll('*')) {
      const rect = element.getBoundingClientRect(),
        style = frame.contentWindow!.getComputedStyle(element);
      if (
        element.matches('img,tr') ||
        style.breakInside === 'avoid' ||
        style.pageBreakInside === 'avoid'
      )
        avoid.push({ top: rect.top - origin, bottom: rect.bottom - origin });
      if (['page', 'always', 'left', 'right'].includes(style.breakBefore))
        breaks.push(rect.top - origin);
      if (['page', 'always', 'left', 'right'].includes(style.breakAfter))
        breaks.push(rect.bottom - origin);
    }
    const slices = pageSlices(height, cssHeight, avoid, breaks);
    doc = await PdfDocument.open(await createBlankDocument(1, size));
    stopDriving = driveCloneLoad(source);
    for (let page = 0; page < slices.length; page++) {
      options.signal?.throwIfAborted();
      const slice = slices[page]!;
      // html2canvas cannot be stopped and waits forever on a clone that never reports back
      // (one removed from the page, say), so Cancel drops its answer instead.
      const canvas = await untilAborted(
        html2canvas(body, {
          x: 0,
          // for a body html2canvas counts from the document's top, the slices from the body's,
          // which the first element's margin moves down
          y: origin + slice.start,
          width: cssWidth,
          height: slice.height,
          scale: 1.5,
          backgroundColor: '#ffffff',
          logging: false,
          allowTaint: false,
          useCORS: false,
          imageTimeout: 5000,
          windowWidth: Math.ceil(cssWidth),
          windowHeight: Math.ceil(height),
        }),
        options.signal,
      );
      options.signal?.throwIfAborted();
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Cannot allocate HTML page image');
      if (page) insertBlankPage(doc, page, size);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const h = (slice.height * 3) / 4,
        w = (cssWidth * 3) / 4;
      const obj = createImageObject(
        doc,
        page,
        { rgba: pixels.data, width: canvas.width, height: canvas.height },
        margin,
        size.height - margin - h,
        w,
        h,
      );
      insertObject(doc, page, obj);
      generateContent(doc, page);
      doc.releasePage(page);
      canvas.width = canvas.height = 0;
      options.onProgress?.(page + 1, slices.length);
      await yieldToMain();
    }
    options.signal?.throwIfAborted();
    return doc.save();
  } finally {
    stopDriving();
    doc?.dispose();
    frame.remove();
  }
}
