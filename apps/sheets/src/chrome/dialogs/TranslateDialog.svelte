<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Translate document… in Sheets (docs/spec/translate-document.md): the shared dialog. -->
<script lang="ts">
  import TranslateDocumentDialog from '@gladoffice/ai-web/TranslateDocumentDialog.svelte'
  import { translatePrompt } from '@gladoffice/ai-web/translate-document'
  import { copiesPrompt } from '@gladoffice/platform/ai-mode'
  import { firstWords, textsLocked, translateOpenWorkbook } from '../../renderer/translate-document'
  import { getChrome } from '../context'

  const chrome = getChrome()
  const ctx = chrome.actions.translateContext()
</script>

{#if ctx && chrome.captureTexts}
  <TranslateDocumentDialog
    lang={chrome.lang}
    onClose={chrome.closeDialog}
    host={{
      pages: 'page',
      replaceOff: textsLocked(ctx.state) ? 'locked' : undefined,
      handOver: copiesPrompt() ? ctx.askAi : undefined,
      sample: () => firstWords(ctx),
      run: (choice, progress) =>
        translateOpenWorkbook(ctx, chrome.captureTexts!, chrome.lang, choice, progress),
    }}
    prompt={(choice) =>
      translatePrompt(
        choice,
        'get_workbook_context { "texts": 0 } (then from its next on, until there is none)',
      )}
  />
{/if}
