import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import '../../engine/helpers/pdfium';
import { useDocumentStore } from '@/app/stores/documentStore';
import { currentDocumentBytes, editorStore, enterEditMode } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { setFallbackFontSource } from '@/engine/text/config';

// Random typing sessions (letters, spaces, Backspace, cursor jumps, sometimes undo
// and redo) on documents from many producers, each checked with Poppler, a
// different PDF engine, against three failures users saw: text that is lost or
// doubled (old objects left on the page), words drawn over each other, and lines
// that vanish from the rendering.
const DOCS = [
  'tests/fixtures/chromium-subset.pdf',
  'tests/fixtures/ghostscript-chromium.pdf',
  'tests/fixtures/libreoffice-mixed.pdf',
  'tests/fixtures/libreoffice-paragraphs.pdf',
  'tests/fixtures/subset-fonts.pdf',
  'tests/fixtures/cairo-styles.pdf',
  'tests/fixtures/cairo-noto.pdf',
  'tests/fixtures/stirling/form-xobject-sample.pdf',
  'tests/fixtures/stirling/cropbox-rotate90.pdf',
  'tests/fixtures/stirling/annotations_out_of_order.pdf',
  'tests/fixtures/stirling/letter-spacing-sample.pdf',
  'tests/fixtures/stirling/paragraph-sample.pdf',
  'tests/fixtures/stirling/subset-font-sample.pdf',
];

const hasPoppler = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    execFileSync('pdftoppm', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

/** Non-space characters of page 1 as Poppler reads them, counted. */
function chars(bytes: Uint8Array): Map<string, number> {
  const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-', '-'], { input: bytes }).toString();
  const out = new Map<string, number>();
  for (const c of text.replace(/\s+/g, '').normalize('NFKC')) out.set(c, (out.get(c) ?? 0) + 1);
  return out;
}

/** Ink per pixel row of page 1: edits move text sideways, never up or down. */
function rowInk(bytes: Uint8Array): number[] {
  const pgm = execFileSync('pdftoppm', ['-f', '1', '-l', '1', '-r', '50', '-gray', '-', '-'], { input: bytes });
  const [, w, h] = pgm.toString('latin1', 0, 40).split(/\s+/).map(Number) as [number, number, number];
  const off = pgm.length - w * h;
  const rows: number[] = [];
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) sum += 255 - pgm[off + y * w + x]!;
    rows.push(sum);
  }
  return rows;
}

/** Pairs of words on one line whose boxes overlap by more than 30%. */
function overlaps(bytes: Uint8Array): string[] {
  const bbox = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', '-', '-'], { input: bytes }).toString();
  const words = [...bbox.matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map(
    (m) => ({ x0: +m[1]!, y0: +m[2]!, x1: +m[3]!, y1: +m[4]!, t: m[5]! }),
  );
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    for (let j = i + 1; j < words.length; j++) {
      const a = words[i]!;
      const b = words[j]!;
      if (Math.abs(a.y0 - b.y0) > 1 || Math.abs(a.y1 - b.y1) > 1) continue;
      const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (ov > 1 && ov > 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) out.push(`${a.t}/${b.t}`);
    }
  }
  return out;
}

let seed = 20260926;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const LETTERS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** The run text after each keystroke of a short session near one spot. */
function session(text: string): string[] {
  const own = text.replace(/\s/g, '');
  let cur = text;
  let pos = Math.floor(rnd() * (text.length + 1));
  const steps: string[] = [];
  for (let i = 0, n = 2 + Math.floor(rnd() * 6); i < n; i++) {
    const r = rnd();
    if (r < 0.5) {
      const c = rnd() < 0.5 ? LETTERS[Math.floor(rnd() * LETTERS.length)]! : (own[Math.floor(rnd() * own.length)] ?? 'a');
      cur = cur.slice(0, pos) + c + cur.slice(pos);
      pos++;
    } else if (r < 0.65) {
      cur = cur.slice(0, pos) + ' ' + cur.slice(pos);
      pos++;
    } else if (r < 0.9) {
      if (pos > 0 && cur[pos - 1] !== '\n' && cur.length > 1) {
        cur = cur.slice(0, pos - 1) + cur.slice(pos);
        pos--;
      }
    } else {
      pos = Math.floor(rnd() * (cur.length + 1));
    }
    if (cur !== (steps[steps.length - 1] ?? text)) steps.push(cur);
  }
  return steps;
}

async function open(bytes: Uint8Array) {
  setFallbackFontSource({ bytes: new Uint8Array(readFileSync('public/fonts/NotoSans-Regular.ttf')) });
  await useDocumentStore.getState().openBytes({ name: 'doc.pdf', bytes });
  await enterEditMode();
  return readPage(editorStore, 0).runs;
}
afterEach(() => useDocumentStore.getState().close());

describe.skipIf(!hasPoppler)('random typing sessions keep the page intact', () => {
  for (const path of DOCS) {
    it(path.split('/').pop()!, async () => {
      const bytes = new Uint8Array(readFileSync(path));
      const runs = (await open(bytes)).filter((r) => /\p{L}{2,}/u.test(r.text)).slice(0, 5).map((r) => ({ id: r.id, text: r.text }));
      // Baseline: the file as the app writes it untouched.
      const saved = (await currentDocumentBytes()) ?? bytes;
      const base = chars(saved);
      const ink = rowInk(saved);
      const overlapping = new Set(overlaps(saved));
      useDocumentStore.getState().close();

      const failures: string[] = [];
      for (const { id, text } of runs) {
        for (let k = 0; k < 2; k++) {
          const steps = session(text);
          const undoRedo = rnd() < 0.3;
          await open(bytes);
          for (const next of steps) editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: id, nextText: next }));
          if (undoRedo) {
            editorStore.undo();
            editorStore.redo();
          }
          const out = (await currentDocumentBytes())!;
          useDocumentStore.getState().close();

          const final = steps[steps.length - 1] ?? text;
          const expected = new Map(base);
          for (const c of text.replace(/\s/g, '').normalize('NFKC')) expected.set(c, (expected.get(c) ?? 0) - 1);
          for (const c of final.replace(/\s/g, '').normalize('NFKC')) expected.set(c, (expected.get(c) ?? 0) + 1);
          const got = chars(out);
          const wrong = [...new Set([...expected.keys(), ...got.keys()])]
            .map((c) => [c, (got.get(c) ?? 0) - (expected.get(c) ?? 0)] as const)
            .filter(([, d]) => d !== 0)
            .map(([c, d]) => `${c}${d > 0 ? '+' : ''}${d}`);
          const after = rowInk(out);
          const vanished = ink.some((v, y) => v > 800 && (after[y] ?? 0) < v * 0.15);
          const over = overlaps(out).filter((o) => !overlapping.has(o));
          if (wrong.length || vanished || over.length) {
            failures.push(
              `${JSON.stringify(text.slice(0, 40))} -> ${JSON.stringify(final.slice(0, 60))}${undoRedo ? ' (undo+redo)' : ''}:` +
                `${wrong.length ? ` chars ${wrong.join(' ')}` : ''}${vanished ? ' vanished' : ''}${over.length ? ` overlap ${over.join(' ')}` : ''}`,
            );
          }
        }
      }
      expect(failures).toEqual([]);
    }, 120_000);
  }
});
