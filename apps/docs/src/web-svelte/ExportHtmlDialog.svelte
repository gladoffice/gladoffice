<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- File › Export › HTML (docs/spec/font-embedding.md, 7): How much of each font, the
     shared choice (@gladoffice/fonts FontScopeChoice), then Export writes the file. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import FontScopeChoice from '@gladoffice/fonts/FontScopeChoice.svelte'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import { htmlExportDialog } from '../renderer/html-export-dialog.svelte'
  import Dialog from './Dialog.svelte'
  import { fontEmbedText } from './font-embed-text'

  let { lang, onClose }: { lang: Lang; onClose(): void } = $props()

  function submit(): void {
    const request = htmlExportDialog.request
    onClose()
    request?.run(htmlExportDialog.scope)
  }
</script>

<Dialog {lang} label={translate(lang, 'appExportHtmlTitle')} class="docs-export-html" {onClose}>
  <div class="modal-row">
    <FontScopeChoice
      scope={htmlExportDialog.scope}
      t={fontEmbedText(lang)}
      onChange={(scope) => (htmlExportDialog.scope = scope)}
    />
  </div>
  <div class="gladoffice-dialog-actions">
    <button onclick={onClose}>{translate(lang, 'appCancel')}</button>
    <button class="gladoffice-dialog-primary" data-export-html onclick={submit}
      >{translate(lang, 'appExport')}</button
    >
  </div>
</Dialog>
