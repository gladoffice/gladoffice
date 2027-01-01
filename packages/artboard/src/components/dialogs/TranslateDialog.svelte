<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import TranslateDocumentDialog from '@gladoffice/ai-web/TranslateDocumentDialog.svelte'
  import { translatePrompt } from '@gladoffice/ai-web/translate-document'
  import { resolveKind } from '../../export/html/kind'
  import { copiesPrompt } from '@gladoffice/platform/ai-mode'
  import { locale } from '../../i18n/locale.svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { translateOpenDocument } from '../../translate/run'
  import { designTexts } from '../../translate/texts'
  import { getEditorConfig } from '../config'
  import { ui } from '../uiState.svelte'

  /** Translate document in Slides and Design (docs/spec/translate-document.md). */
  const config = getEditorConfig()
  const open = $derived(ui.dialog === 'translate')
</script>

{#if open}
  <TranslateDocumentDialog
    lang={locale.current}
    host={{
      pages: resolveKind(editor.doc) === 'deck' ? 'slide' : 'page',
      handOver: copiesPrompt() ? config.askAgent : undefined,
      sample: () =>
        designTexts(editor.documentNow)
          .map(({ text }) => text.replace(/<[^>]*>/g, ' '))
          .join(' ')
          .slice(0, 5000),
      run: (choice, progress) => translateOpenDocument(editor, config, choice, progress),
    }}
    prompt={(choice) =>
      translatePrompt(
        choice,
        'design_read { "texts": true } (with page, one at a time, when it is too large at once)',
      )}
    onClose={() => (ui.dialog = null)}
  />
{/if}
