// SPDX-License-Identifier: Apache-2.0
/** Printing: render the pages to images inside a hidden iframe and call its print(). */
import { trustedHtml } from '@gladoffice/platform/trusted-types';
import { renderPages } from '@/engine/convert';
import { blocked, readDocument } from './runDocumentOp';
import { typedCommit, typedIn } from './turns';
import { uiStore } from '@/app/stores/uiStore';
import { documentStore } from '@/app/stores/documentStore';
import { isOwnerUnlocked, readPermissions } from '@/engine/pdfium/security';
import { t } from '@/app/i18n.svelte';
import { errorMessage } from '@/app/error-message';

function toDataUrl(rgba: Uint8ClampedArray, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  const data = new Uint8ClampedArray(new ArrayBuffer(rgba.length));
  data.set(rgba);
  ctx.putImageData(new ImageData(data, width, height), 0, 0);
  return canvas.toDataURL('image/jpeg', 0.92);
}

let frame: HTMLIFrameElement | null = null;
let printGeneration = 0;
let cancelPendingPrint: (() => void) | null = null;

/** Print `pages` at `dpi`. Resolves once the print dialog has been requested. */
export async function printPages(pages: number[], dpi = 150): Promise<boolean> {
  if (typedCommit() && !(await typedIn())) return false;
  const source = documentStore.getState();
  const doc = source.doc;
  if (!doc || doc.isDisposed || source.loading || !Number.isFinite(dpi) || dpi <= 0) return false;
  const canPrint = () => {
    if (isOwnerUnlocked(doc)) return true;
    const permissions = readPermissions(doc);
    // The PDF low-quality print permission permits at most 150 DPI.
    return permissions.print && (dpi <= 150 || permissions.printHighQuality);
  };
  const request = printGeneration + 1;
  const isCurrent = () => {
    const current = documentStore.getState();
    return (
      request === printGeneration &&
      current.doc === doc &&
      current.sourceGeneration === source.sourceGeneration &&
      !current.loading &&
      !doc.isDisposed &&
      current.revision === source.revision &&
      current.pageRevisions === source.pageRevisions &&
      canPrint()
    );
  };
  if (!canPrint()) {
    const message = !readPermissions(doc).print
      ? t('dialogs.print.permissionDenied')
      : t('dialogs.print.highQualityDenied');
    uiStore.getState().showError(t('dialogs.error.title'), message);
    return false;
  }
  // another operation (an earlier print too) is running: this request is refused
  // before it claims the print, so the running one is not discarded
  if (blocked()) return false;
  printGeneration = request;
  cancelPendingPrint?.();
  const rendered = await readDocument('print', async (doc) => {
    const out: { src: string; width: number; height: number }[] = [];
    await renderPages(
      doc,
      pages,
      dpi,
      (p) => {
        const info = doc.pageInfo(p.pageIndex);
        out.push({
          src: toDataUrl(p.rgba, p.width, p.height),
          width: info.width,
          height: info.height,
        });
      },
      (done, total) => uiStore.getState().setBusyDetail(`${done} / ${total}`),
    );
    return out;
  });
  if (!rendered || !rendered.length || !isCurrent()) return false;
  cancelPendingPrint?.();
  // Completed requests retain their own frames until afterprint, even when a
  // browser returns from print() before its dialog closes.
  frame = document.createElement('iframe');
  frame.style.position = 'fixed';
  frame.style.right = '0';
  frame.style.bottom = '0';
  frame.style.width = '0';
  frame.style.height = '0';
  frame.style.border = '0';
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('data-testid', 'print-frame');
  document.body.appendChild(frame);
  const ownedFrame = frame;
  let releaseLifecycle = () => {};
  const removeFrame = () => {
    releaseLifecycle();
    ownedFrame.remove();
    if (frame === ownedFrame) frame = null;
  };
  const win = ownedFrame.contentWindow;
  const docEl = ownedFrame.contentDocument;
  if (!win || !docEl) {
    removeFrame();
    return false;
  }
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Print</title><style>
    @page { margin: 0; }
    ${rendered.map((p, index) => `@page pdf-page-${index} { size: ${p.width}pt ${p.height}pt; margin: 0; }`).join('\n')}
    html, body { margin: 0; padding: 0; }
    .sheet { page-break-after: always; break-after: page; display: block; margin: 0; padding: 0; }
    .sheet:last-child { page-break-after: auto; break-after: auto; }
    .page { display: block; width: 100%; height: 100%; object-fit: contain; }
  </style></head><body>${rendered.map((p, index) => `<section class="sheet" data-print-page="${index}" style="page:pdf-page-${index};width:${p.width}pt;height:${p.height}pt"><img class="page" src="${p.src}"></section>`).join('')}</body></html>`;
  docEl.open();
  docEl.write(trustedHtml(html));
  docEl.close();
  const ready = await new Promise<boolean>((resolve) => {
    const imgs = Array.from(docEl.images);
    let left = imgs.length;
    let settled = false;
    let unsubscribe = () => {};
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      for (const img of imgs) img.onload = img.onerror = null;
      if (cancelPendingPrint === cancel) cancelPendingPrint = null;
      if (!ok) removeFrame();
      resolve(ok);
    };
    const cancel = () => finish(false);
    cancelPendingPrint = cancel;
    unsubscribe = documentStore.subscribe(() => {
      if (!isCurrent()) finish(false);
    });
    if (!isCurrent()) {
      finish(false);
      return;
    }
    if (!left) finish(true);
    for (const img of imgs) {
      if (img.complete) {
        if (--left === 0) finish(true);
      } else {
        img.onload = () => {
          if (--left === 0) finish(true);
        };
        img.onerror = () => finish(false);
      }
    }
  });
  if (!ready || !isCurrent() || frame !== ownedFrame || !ownedFrame.isConnected) {
    removeFrame();
    return false;
  }
  // afterprint is the browser's lifecycle boundary, not the return from print().
  // A late event from an older frame only releases that frame's resources.
  const unsubscribe = documentStore.subscribe((current) => {
    if (
      current.doc !== doc ||
      doc.isDisposed ||
      current.loading ||
      current.sourceGeneration !== source.sourceGeneration
    )
      removeFrame();
  });
  releaseLifecycle = () => {
    unsubscribe();
    win.removeEventListener('afterprint', removeFrame);
    window.removeEventListener('pagehide', removeFrame);
  };
  win.addEventListener('afterprint', removeFrame, { once: true });
  window.addEventListener('pagehide', removeFrame, { once: true });
  try {
    win.focus();
    win.print();
    return true;
  } catch (error) {
    removeFrame();
    uiStore.getState().showError(t('dialogs.error.title'), errorMessage(error));
    return false;
  }
}
