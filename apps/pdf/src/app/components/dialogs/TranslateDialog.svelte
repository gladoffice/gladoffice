<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Translate document… in PDF (docs/spec/translate-document.md): the shared dialog. -->
<script lang="ts">
  import TranslateDocumentDialog from '@gladoffice/ai-web/TranslateDocumentDialog.svelte';
  import { translatePrompt } from '@gladoffice/ai-web/translate-document';
  import { copiesPrompt } from '@gladoffice/platform/ai-mode';
  import { lang } from '@/web-svelte/reactive';
  import { firstWords, translateOpenPdf } from '@/app/document/translate-document';
  import { documentStore } from '@/app/stores/documentStore';
  import { isEncrypted } from '@/engine/pdfium/security';
  import { askPdfAgent } from '../ai/pdf-agent-entry';

  let { onClose }: { onClose: () => void } = $props();
  const { doc } = documentStore.getState();
</script>

<TranslateDocumentDialog
  lang={lang()}
  {onClose}
  host={{
    pages: 'page',
    replaceOff: !doc || isEncrypted(doc) ? 'locked' : undefined,
    unprotected: !!doc && isEncrypted(doc),
    handOver: copiesPrompt() ? askPdfAgent : undefined,
    sample: firstWords,
    run: (choice, progress) => translateOpenPdf(lang(), choice, progress),
  }}
  prompt={(choice) =>
    translatePrompt(
      choice,
      'pdf_texts_read (then from its next on, until there is none)',
      'pdf_texts_write',
    )}
/>
