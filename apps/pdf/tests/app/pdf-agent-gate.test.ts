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
    // the editor takes no operation while another runs
    const once = async (operation: () => Promise<boolean>) => {
      while (!(await operation())) await new Promise((resolve) => setTimeout(resolve, 1));
    };
    return {
      surface,
      async person(n) {
        await once(() => pageActions.rotate([0], n % 2 ? 1 : 3));
        return 'rotate: all pages';
      },
      kept: () => pages()[0] === 1,
      others: {
        async 'a blank page'() {
          await pageActions.insertBlank(2);
          return 'insert: all pages';
        },
        'text typed in edit mode'() {
          documentStore.getState().markPageChanged(1);
          return 'edit: pages 2';
        },
      },
      content: pages,
      edit: () => ({ name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } }),
      slow: { name: 'pdf_pages_rotate', input: { pages: [2], quarterTurns: 1 } },
      holds: true,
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
