<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Translate document… in Docs (docs/spec/translate-document.md): the shared dialog. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import TranslateDocumentDialog from '@gladoffice/ai-web/TranslateDocumentDialog.svelte'
  import { translatePrompt } from '@gladoffice/ai-web/translate-document'
  import { copiesPrompt } from '@gladoffice/platform/ai-mode'
  import type { DocumentController } from '../renderer/document-controller.svelte'
  import { translateOpenDocument } from '../renderer/translate-document'

  let { vm, lang, onClose }: { vm: DocumentController; lang: Lang; onClose(): void } = $props()
</script>

<TranslateDocumentDialog
  {lang}
  {onClose}
  host={{
    pages: 'page',
    replaceOff: vm.readMode || vm.isProtected ? 'locked' : vm.trackChanges ? 'tracked' : undefined,
    handOver: copiesPrompt() ? vm.askSendNow : undefined,
    sample: () => {
      const { doc } = vm.editor.state
      return doc.textBetween(0, Math.min(doc.content.size, 5000), ' ', ' ')
    },
    run: (choice, progress) => translateOpenDocument(vm, lang, choice, progress),
  }}
  prompt={(choice) =>
    translatePrompt(
      choice,
      'get_document_context { "texts": 0 } (then from its next on, until there is none)',
    )}
/>
