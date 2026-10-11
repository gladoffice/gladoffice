<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n/runtime.svelte'
  import { pageEditors } from '../page-editors'
  import ImportStrip from './ImportStrip.svelte'
  import EditorChoiceStrip from './EditorChoiceStrip.svelte'
  import { workspace, retryTab, mountInPage, type Tab } from '../lib/workspace.svelte'

  let { tab }: { tab: Tab } = $props()
  // A panel never changes its tab or kind.
  const load = untrack(() => pageEditors[tab.kind])
  // Created once: changing an iframe's src or moving it would reload the editor.
  const src = new URL('editor.html', document.baseURI).href
  let page = $state<HTMLElement>()

  // Mount once, when the container exists; theme or language changes reach the
  // editor through its handle, never by mounting it again.
  $effect(() => {
    const container = page
    if (load && container) untrack(() => void mountInPage(tab, container, load))
  })
</script>

<div
  id="panel-{tab.id}"
  class="editor-panel"
  role="tabpanel"
  aria-labelledby="tab-{tab.id}"
  hidden={workspace.active !== tab.id}
>
  {#if tab.failure}
    <div class="editor-loading editor-error" role="status">
      <h2>{t('couldNotOpenTitle', { name: tab.title })}</h2>
      <p dir="auto">{tab.failure === true ? t('editorLoadFailed') : tab.failure}</p>
      <button class="primary-button" onclick={() => retryTab(tab)}>{t('tryAgain')}</button>
    </div>
  {:else if !tab.mounted && !tab.openingProgress}
    <div class="editor-loading" role="status">
      <span class="spinner" aria-hidden="true"></span><span>{t('openingWorkspace')}</span>
    </div>
  {/if}
  {#if tab.kind === 'slides'}
    <ImportStrip {tab} />
  {/if}
  <EditorChoiceStrip {tab} />
  {#if load}
    <div class="editor-page" data-editor-kind={tab.kind} bind:this={page}></div>
  {:else}
    <iframe
      class="editor-frame"
      allowfullscreen
      allow="clipboard-read; clipboard-write; fullscreen"
      data-editor-kind={tab.kind}
      title={t('editorFrameTitle', { kind: t(`label_${tab.kind}`), name: tab.title })}
      {src}
      bind:this={tab.frame}
    ></iframe>
  {/if}
</div>
