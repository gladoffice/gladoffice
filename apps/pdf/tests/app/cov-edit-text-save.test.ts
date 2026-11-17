// SPDX-License-Identifier: Apache-2.0
// Coverage: the shell's Save (which takes Ctrl+S before the editor sees it) ends the text
// edit in progress, so what that edit commits on blur is in the saved bytes.
import '../engine/helpers/pdfium';
import { readFileSync } from 'node:fs';
import { flushSync } from 'svelte';
import { afterEach, expect, it, vi } from 'vitest';
import type { EditorContext, OfficeFile } from '@gladoffice/platform';
import { mountEditor, type PdfEditorHandle } from '@/web/index';
import { editorStore, enterEditMode, withTextFonts } from '@/app/editor/editorSession';
import { readPage } from '@/engine/text/session';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { PdfDocument } from '@/engine/pdfium/document';
import { extractPageText } from '@/engine/pdfium/text';

vi.mock('@/app/App.svelte', () => ({ default: () => ({}) }));

const ORIGINAL = new Uint8Array(readFileSync('tests/fixtures/subset-fonts.pdf'));

let handle: PdfEditorHandle | undefined;
afterEach(() => {
  flushSync(() => handle?.dispose());
  handle = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

async function open() {
  const file: OfficeFile = {
    id: 'source-id',
    name: 'source.pdf',
    bytes: ORIGINAL,
    mimeType: 'application/pdf',
    lastModified: 0,
  };
  const context: EditorContext = {
    file,
    platform: { files: { save: vi.fn(), export: vi.fn() } } as unknown as EditorContext['platform'],
    exportFile: vi.fn(async () => true),
    openNew: vi.fn(),
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
  };
  handle = await mountEditor(document.createElement('div'), context);
  await enterEditMode();
}

/**
 * A focused run editor whose blur commits a change, the way the text overlay commits its
 * Wrap reflow when the edit ends.
 */
function focusedRunEditor(): HTMLElement {
  const fox = readPage(editorStore, 0).runs.find((r) => r.text.includes('lazy dog'))!;
  const box = document.body.appendChild(document.createElement('div'));
  box.setAttribute('contenteditable', 'true');
  box.tabIndex = 0;
  box.addEventListener('blur', () => {
    const nextText = fox.text.replace('dog', 'cat');
    withTextFonts(nextText, () =>
      editorStore.dispatch(new EditTextCommand({ pageIndex: 0, runId: fox.id, nextText })),
    );
  });
  box.focus();
  expect(document.activeElement).toBe(box);
  return box;
}

async function text(bytes: Uint8Array): Promise<string> {
  const doc = await PdfDocument.open(bytes);
  try {
    return extractPageText(doc, 0);
  } finally {
    doc.dispose();
  }
}

it('a user save ends the text edit in progress before the bytes are taken', async () => {
  await open();
  const box = focusedRunEditor();
  const file = await handle!.save();
  expect(document.activeElement).not.toBe(box);
  expect(await text(file.bytes)).toContain('lazy cat');
});

it('a background save leaves the caret in the run being edited', async () => {
  await open();
  const box = focusedRunEditor();
  const file = await handle!.save({ background: true });
  expect(document.activeElement).toBe(box);
  expect(await text(file.bytes)).toContain('lazy dog');
});
