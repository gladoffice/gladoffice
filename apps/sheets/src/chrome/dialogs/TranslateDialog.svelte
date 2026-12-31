<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Translate document… in Sheets (docs/spec/translate-document.md): the shared dialog. The code that
     reads the workbook comes from an action: the chrome's typecheck follows its imports. -->
<script lang="ts">
  import TranslateDocumentDialog from '@gladoffice/ai-web/TranslateDocumentDialog.svelte'
  import { translatePrompt } from '@gladoffice/ai-web/translate-document'
  import { getChrome } from '../context'

  const chrome = getChrome()
  const host =
    chrome.captureTexts && chrome.actions.translateHost(chrome.captureTexts, () => chrome.lang)
</script>

{#if host}
  <TranslateDocumentDialog
    lang={chrome.lang}
    onClose={chrome.closeDialog}
    {host}
    prompt={(choice) =>
      translatePrompt(
        choice,
        'get_workbook_context { "texts": 0 } (then from its next on, until there is none)',
      )}
  />
{/if}
