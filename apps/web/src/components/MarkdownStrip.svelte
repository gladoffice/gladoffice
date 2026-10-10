<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The editor choice for a Markdown file, above its editor (docs/spec/editors.md). -->
<script lang="ts">
  import { icon } from '../icons'
  import { isMarkdown, markdownEditors } from '../file-kind'
  import { t } from '../i18n/runtime.svelte'
  import { reopenMarkdown, type Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  const other = $derived(markdownEditors.find((kind) => kind !== tab.kind))
  const shown = $derived(
    !!tab.file && isMarkdown(tab.file.name) && markdownEditors.includes(tab.kind) && !!other,
  )
  let closed = $state(false)
</script>

{#if shown && other && !closed}
  <div class="import-strip" role="region" aria-label={t('markdownStripLabel')} data-markdown-strip>
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html icon('info')}</span>
      <p>{tab.kind === 'code' ? t('markdownAsSource') : t('markdownAsDocument')}</p>
      <button class="quiet-button" onclick={() => void reopenMarkdown(tab, other)}
        >{other === 'code' ? t('markdownEditSource') : t('markdownEditDocument')}</button
      >
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => (closed = true)}
        >{@html icon('close')}</button
      >
    </div>
  </div>
{/if}
