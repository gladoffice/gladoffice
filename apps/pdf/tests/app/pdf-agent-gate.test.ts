// SPDX-License-Identifier: Apache-2.0
import '../engine/helpers/pdfium';
import { agentGateContract } from '../../../../packages/platform/tests/agent-gate-contract';
import { pageActions } from '@/app/document/pageActions';
import { detachEditor } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { openAgent, textPdf } from './helpers/agent-ops';

const pages = () => documentStore.getState().pages.map((page) => page.rotation);

agentGateContract(
  'PDF',
  async () => {
    const surface = await openAgent(await textPdf());
    return {
      surface,
      async person(n) {
        await pageActions.rotate([1], n % 2 ? 1 : 3);
        return 'Pages 1';
      },
      kept: () => pages()[0] === 1,
      others: {
        async 'the page the AI edits'() {
          await pageActions.rotate([2], 1);
          return 'Pages 2';
        },
      },
      content: pages,
      edit: () => ({ name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } }),
      slow: { name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } },
      read: { name: 'pdf_pages_list', input: { pages: [1, 2] } },
      idle: {
        // the mount adopts the saved bytes after a clean save (src/web/index.ts)
        async save() {
          const state = documentStore.getState();
          await state.replaceBytes(state.file!.bytes);
          documentStore.getState().setDirty(false);
        },
      },
      dispose() {
        surface.dispose();
        detachEditor();
        documentStore.getState().close();
      },
    };
  },
  { rounds: 120 },
);
