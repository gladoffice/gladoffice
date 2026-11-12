<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getEditor } from '../../store/editor.svelte'
  import type { Snippet } from 'svelte'
  const editor = getEditor()
  const { t } = editor

  let {
    panelKey,
    fallbackClassName,
    children,
  }: {
    panelKey: string
    fallbackClassName: string
    children: Snippet
  } = $props()
</script>

<svelte:boundary onerror={(error) => console.error('Panel render failed', error)}>
  {@render children()}
  {#snippet failed(_error, reset)}
    <section class="panel-error {fallbackClassName}" role="alert">
      <strong>{t('panel.errorTitle', { panel: t(panelKey) })}</strong>
      <span>{t('panel.errorHint')}</span>
      <button type="button" onclick={reset}>{t('panel.reload')}</button>
    </section>
  {/snippet}
</svelte:boundary>
