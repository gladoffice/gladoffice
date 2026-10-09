/** Printing: render the pages to images inside a hidden iframe and call its print(). */
import { renderPages } from '@/engine/convert';
import { readDocument } from './runDocumentOp';
import { useUiStore } from '@/app/stores/uiStore';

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

/** Print `pages` at `dpi`. Resolves once the print dialog has been requested. */
export async function printPages(pages: number[], dpi = 150): Promise<boolean> {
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
      (done, total) => useUiStore.getState().setBusyDetail(`${done} / ${total}`),
    );
    return out;
  });
  if (!rendered || !rendered.length) return false;
  frame?.remove();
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
  const win = frame.contentWindow;
  const docEl = frame.contentDocument;
  if (!win || !docEl) return false;
  const first = rendered[0]!;
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Print</title><style>
    @page { size: ${first.width}pt ${first.height}pt; margin: 0; }
    html, body { margin: 0; padding: 0; }
    .page { page-break-after: always; break-after: page; display: block; width: 100%; height: 100%; object-fit: contain; }
    .page:last-child { page-break-after: auto; break-after: auto; }
  </style></head><body>${rendered.map((p) => `<img class="page" src="${p.src}" style="width:${p.width}pt;height:${p.height}pt">`).join('')}</body></html>`;
  docEl.open();
  docEl.write(html);
  docEl.close();
  await new Promise<void>((resolve) => {
    const imgs = Array.from(docEl.images);
    let left = imgs.length;
    if (!left) resolve();
    for (const img of imgs) {
      if (img.complete) {
        if (--left === 0) resolve();
      } else {
        img.onload = img.onerror = () => {
          if (--left === 0) resolve();
        };
      }
    }
  });
  win.focus();
  win.print();
  return true;
}
