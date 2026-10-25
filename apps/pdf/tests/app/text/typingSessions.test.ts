// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import '../../engine/helpers/pdfium';
import { documentStore } from '@/app/stores/documentStore';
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
  const text = execFileSync('pdftotext', ['-f', '1', '-l', '1', '-', '-'], {
    input: bytes,
  }).toString();
  const out = new Map<string, number>();
  for (const c of text.replace(/\s+/g, '').normalize('NFKC')) out.set(c, (out.get(c) ?? 0) + 1);
  return out;
}

/**
 * Ink per pixel row of page 1 (per column on a page rotated a quarter turn):
 * edits move text along its line, never across it.
 */
function rowInk(bytes: Uint8Array, quarterTurn: boolean): number[] {
  // pdftoppm writes image files, never stdout: render into a scratch directory.
  const dir = mkdtempSync(join(tmpdir(), 'otp-ink-'));
  let pgm: Buffer;
  try {
    execFileSync(
      'pdftoppm',
      ['-f', '1', '-l', '1', '-r', '50', '-gray', '-singlefile', '-', join(dir, 'page')],
      { input: bytes },
    );
    pgm = readFileSync(join(dir, 'page.pgm'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const [, w, h] = pgm.toString('latin1', 0, 40).split(/\s+/).map(Number) as [
    number,
    number,
    number,
  ];
  if (!(w > 0 && h > 0)) throw new Error('pdftoppm gave no image');
  const off = pgm.length - w * h;
  const rows: number[] = new Array(quarterTurn ? w : h).fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) rows[quarterTurn ? x : y] += 255 - pgm[off + y * w + x]!;
  }
  return rows;
}

/**
 * Bands of consecutive inked rows: one per line of text. Deleting a "g" empties
 * its descender rows, not the line, so lines are compared as whole bands.
 */
function bands(rows: number[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let start = -1;
  rows.forEach((v, y) => {
    if (v > 200 && start < 0) start = y;
    if (v <= 200 && start >= 0) {
      out.push([start, y]);
      start = -1;
    }
  });
  if (start >= 0) out.push([start, rows.length]);
  return out.filter(([a, b]) => sum(rows, a, b) > 2000);
}
const sum = (rows: number[], from: number, to: number) =>
  rows.slice(from, to).reduce((a, b) => a + b, 0);

/** Pairs of words on one line whose boxes overlap by more than 30%. */
function overlaps(bytes: Uint8Array): string[] {
  const bbox = execFileSync('pdftotext', ['-bbox', '-f', '1', '-l', '1', '-', '-'], {
    input: bytes,
  }).toString();
  const words = [
    ...bbox.matchAll(
      /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g,
    ),
  ].map((m) => ({ x0: +m[1]!, y0: +m[2]!, x1: +m[3]!, y1: +m[4]!, t: m[5]! }));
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

// TYPING_SESSIONS_SEED, _ROUNDS and _EXTRA (paths joined by ":") widen a local run.
let seed = Number(process.env.TYPING_SESSIONS_SEED ?? 20260926);
const ROUNDS = Number(process.env.TYPING_SESSIONS_ROUNDS ?? 2);
DOCS.push(...(process.env.TYPING_SESSIONS_EXTRA?.split(':').filter(Boolean) ?? []));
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
      const c =
        rnd() < 0.5
          ? LETTERS[Math.floor(rnd() * LETTERS.length)]!
          : (own[Math.floor(rnd() * own.length)] ?? 'a');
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
  setFallbackFontSource({
    bytes: new Uint8Array(readFileSync('assets/fonts/NotoSans-Regular.ttf')),
  });
  await documentStore.getState().openBytes({ name: 'doc.pdf', bytes });
  await enterEditMode();
  return readPage(editorStore, 0).runs;
}
afterEach(() => documentStore.getState().close());

describe.skipIf(!hasPoppler)('random typing sessions keep the page intact', () => {
  for (const path of DOCS) {
    it(
      path.split('/').pop()!,
      async () => {
        const bytes = new Uint8Array(readFileSync(path));
        const runs = (await open(bytes))
          .filter((r) => /\p{L}{2,}/u.test(r.text))
          .slice(0, 5)
          .map((r) => ({ id: r.id, text: r.text }));
        // Baseline: the file as the app writes it untouched.
        const saved = (await currentDocumentBytes()) ?? bytes;
        const base = chars(saved);
        const info = execFileSync('pdfinfo', ['-f', '1', '-l', '1', '-'], {
          input: saved,
        }).toString();
        const quarterTurn = /Page\s+1 rot:\s+(90|270)/.test(info);
        const ink = rowInk(saved, quarterTurn);
        const overlapping = new Set(overlaps(saved));
        documentStore.getState().close();

        const failures: string[] = [];
        for (const { id, text } of runs) {
          for (let k = 0; k < ROUNDS; k++) {
            const steps = session(text);
            const undoRedo = rnd() < 0.3;
            await open(bytes);
            for (const next of steps)
              editorStore.dispatch(
                new EditTextCommand({ pageIndex: 0, runId: id, nextText: next }),
              );
            if (undoRedo) {
              editorStore.undo();
              editorStore.redo();
            }
            const out = (await currentDocumentBytes())!;
            documentStore.getState().close();

            const final = steps[steps.length - 1] ?? text;
            const expected = new Map(base);
            for (const c of text.replace(/\s/g, '').normalize('NFKC'))
              expected.set(c, (expected.get(c) ?? 0) - 1);
            for (const c of final.replace(/\s/g, '').normalize('NFKC'))
              expected.set(c, (expected.get(c) ?? 0) + 1);
            const got = chars(out);
            const wrong = [...new Set([...expected.keys(), ...got.keys()])]
              .map((c) => [c, (got.get(c) ?? 0) - (expected.get(c) ?? 0)] as const)
              .filter(([, d]) => d !== 0)
              .map(([c, d]) => `${c}${d > 0 ? '+' : ''}${d}`);
            const after = rowInk(out, quarterTurn);
            // Deleting letters takes their ink away: scale the bar by what is left.
            const kept = Math.min(
              1,
              final.replace(/\s/g, '').length / Math.max(1, text.replace(/\s/g, '').length),
            );
            const vanished = bands(ink).some(
              ([y0, y1]) => sum(after, y0, y1) < 0.3 * kept * sum(ink, y0, y1),
            );
            const over = overlaps(out).filter((o) => !overlapping.has(o));
            // Poppler must read the file as written, without repairing it.
            const damaged = /Syntax Error/.test(
              spawnSync('pdfinfo', ['-'], { input: out }).stderr.toString(),
            );
            if (wrong.length || vanished || over.length || damaged) {
              failures.push(
                `${JSON.stringify(text.slice(0, 40))} -> ${JSON.stringify(final.slice(0, 60))}${undoRedo ? ' (undo+redo)' : ''}:` +
                  `${wrong.length ? ` chars ${wrong.join(' ')}` : ''}${vanished ? ' vanished' : ''}${over.length ? ` overlap ${over.join(' ')}` : ''}${damaged ? ' damaged file' : ''}`,
              );
            }
          }
        }
        expect(failures).toEqual([]);
      },
      120_000,
    );
  }
});
