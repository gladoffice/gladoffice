// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte';
import { vi } from 'vitest';
import type { AgentSurface, EditorContext } from '@gladoffice/platform';
import '../engine/helpers/pdfium';
import { agentGateContract } from '../../../../packages/platform/tests/agent-gate-contract';
import { annotationActions } from '@/app/annotations/annotationActions';
import { pageActions } from '@/app/document/pageActions';
import { undoEditorOp } from '@/app/document/runDocumentOp';
import { editorStore, enterEditMode, withTextFonts } from '@/app/editor/editorSession';
import { formActions } from '@/app/forms/formActions';
import { documentStore } from '@/app/stores/documentStore';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { readPage } from '@/engine/text/session';
import { createField, FIELD, readFields } from '@/engine/pdfium/forms';
import { ANNOT, type AnnotationSpec } from '@/engine/pdfium/annots';
import { PdfDocument } from '@/engine/pdfium/document';
import { mountEditor } from '@/web/index';
import { textPdf } from './helpers/agent-ops';

class Observer {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal('ResizeObserver', Observer);
vi.stubGlobal('IntersectionObserver', Observer);
vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
HTMLElement.prototype.scrollIntoView = () => {};

const pages = () => documentStore.getState().pages.map((page) => page.rotation);

async function formPdf(): Promise<Uint8Array> {
  const doc = await PdfDocument.open(await textPdf());
  createField(doc, 0, {
    type: FIELD.TEXTFIELD,
    name: 'Name',
    value: 'Before',
    rect: { left: 50, bottom: 50, right: 200, top: 80 },
  });
  const bytes = doc.save();
  doc.dispose();
  return bytes;
}

agentGateContract(
  'PDF',
  async () => {
    let shell = 0;
    const target = document.body.appendChild(document.createElement('div'));
    const handle = await mountEditor(target, {
      file: {
        id: 'f1',
        name: 'source.pdf',
        bytes: await formPdf(),
        mimeType: 'application/pdf',
        lastModified: 0,
      },
      platform: {} as EditorContext['platform'],
      lang: 'en',
      agentSessionId: 'gate',
      onEdit: (rev) => (shell = rev),
      onDirty: vi.fn(),
      onTitle: vi.fn(),
      exportFile: vi.fn(async () => true),
    });
    // the editor takes no operation while another runs
    const once = async (operation: () => Promise<boolean>) => {
      while (!(await operation())) await new Promise((resolve) => setTimeout(resolve, 1));
    };
    let n = 0;
    return {
      surface: handle.agent as AgentSurface,
      shell: () => shell,
      takeBack: undoEditorOp,
      async person(n) {
        await once(() => pageActions.rotate([0], n % 2 ? 1 : 3));
        return 'rotate: page 1';
      },
      kept: () => pages()[0] === 1,
      others: {
        async 'a blank page'() {
          await once(() => pageActions.insertBlank(2));
          return 'insert: page 3';
        },
        async 'a form field filled'() {
          const { index } = readFields(documentStore.getState().doc!, 0)[0]!;
          await once(() => formActions.setValue(0, index, `typed ${++n}`));
          return 'fill: page 1, field "Name"';
        },
        async 'a note'() {
          const rect = { left: 20, bottom: 20, right: 40, top: 40 };
          const contents = `typed ${++n}`;
          await once(() =>
            annotationActions.create(0, { subtype: ANNOT.TEXT, rect, contents } as AnnotationSpec),
          );
          return `annotate: page 1, note "${contents}"`;
        },
        async 'text typed in edit mode'() {
          await enterEditMode();
          const { id: runId, text } = readPage(editorStore, 1).runs[0]!;
          const nextText = `${text.slice(1)}${text[0]}`;
          await withTextFonts(nextText, () =>
            editorStore.dispatch(new EditTextCommand({ pageIndex: 1, runId, nextText })),
          );
          return 'edit: page 2';
        },
      },
      content: () => [pages(), readFields(documentStore.getState().doc!, 0)[0]!.value],
      edit: () => ({ name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } }),
      slow: { name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } },
      holds: true,
      steps: {
        'a blank page': [
          () => ({
            name: 'pdf_pages_insert_blank',
            input: { beforePage: 1, count: 1, paper: { width: 200, height: 200 } },
          }),
        ],
        'the title': [() => ({ name: 'pdf_metadata_set', input: { title: `AI ${++n}` } })],
      },
      read: { name: 'pdf_pages_list', input: { pages: [1, 2] } },
      idle: {
        // the shell writes what it captured, and the mount adopts it
        async save() {
          const file = await handle.save();
          window.dispatchEvent(
            new CustomEvent('gladoffice-save-complete', { detail: { file, clean: true } }),
          );
          await new Promise((resolve) => setTimeout(resolve, 30));
        },
      },
      dispose() {
        flushSync(() => handle.dispose());
        target.remove();
      },
    };
  },
  { rounds: 120 },
);
