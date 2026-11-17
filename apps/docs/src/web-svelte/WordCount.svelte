<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Lang } from '@gladoffice/i18n'
  import { translate } from '@gladoffice/docs-core/i18n/locale'
  import type { DocStats } from '../renderer/view-controls'
  import Dialog from './Dialog.svelte'
  let { stats, onClose, lang }: { stats: DocStats; onClose(): void; lang: Lang } = $props()
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key)
  const rows = [
    ['appStatPages', 'pages'],
    ['appStatWords', 'words'],
    ['appStatAsianChars', 'asianChars'],
    ['appStatNonAsianWords', 'nonAsianWords'],
    ['appStatCharsNoSpaces', 'charsNoSpace'],
    ['appStatCharsWithSpaces', 'charsWithSpace'],
    ['appStatParagraphs', 'paragraphs'],
    ['appStatLines', 'lines'],
  ] as const
</script>

<Dialog {lang} label={t('appWordCountTitle')} {onClose}>
  <table class="stats-table">
    <tbody>
      {#each rows as [label, field] (field)}<tr><td>{t(label)}</td><td>{stats[field]}</td></tr
        >{/each}
    </tbody>
  </table>
  <div class="gladoffice-dialog-actions">
    <button class="gladoffice-dialog-primary" onclick={onClose}>{t('appClose')}</button>
  </div>
</Dialog>
