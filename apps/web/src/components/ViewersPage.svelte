<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  // The Other viewers page (docs/spec/viewers.md, Shell): loaded the first time it opens,
  // shown in Home's place. Choosing a viewer asks for a file of its formats.
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { editors, pageViewers } from '../file-kind'
  import { fileTile } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { ui } from '../lib/ui.svelte'
  import { activate, exportFromEditor, openFilesIn } from '../lib/workspace.svelte'

  function home(event: MouseEvent): void {
    if (!plainClick(event)) return
    event.preventDefault()
    ui.viewers = false
    activate('home')
  }

  // Batch convert images (conversions.md, 4): the Image editor's dialog, loaded on the click
  async function batchPictures(): Promise<void> {
    const { openBatch } = await import('@gladoffice/image-editor/batch')
    openBatch({ lang: currentLang, exportFile: exportFromEditor })
  }
</script>

<div class="viewers-panel">
  <section class="viewers-page" aria-labelledby="viewers-page-title">
    <a class="viewers-back" href="#/home" onclick={home}>{t('backToHome')}</a>
    <h1 id="viewers-page-title">{t('label_viewers')}</h1>
    <div class="viewers-grid">
      {#each pageViewers as kind (kind)}
        {@const extensions = editors[kind].extensions}
        <button type="button" class="viewer-choice {kind}" onclick={() => void openFilesIn(kind)}>
          <span class="viewer-tile">{@html trustedHtml(fileTile(kind))}</span>
          <span class="viewer-name">{t(`label_${kind}`)}</span>
          <!-- the hex viewer has no formats of its own: it opens any file -->
          <span class="viewer-formats"
            >{extensions.length
              ? extensions.map((extension) => `.${extension}`).join(' ')
              : t('viewersOpenAsHex')}</span
          >
        </button>
      {/each}
    </div>
    <button type="button" class="viewers-tool" onclick={() => void batchPictures()}
      >{t('viewersBatchPictures')}</button
    >
  </section>
</div>

<style>
  .viewers-panel {
    height: 100%;
    overflow: auto;
  }
  .viewers-page {
    box-sizing: border-box;
    width: 100%;
    max-width: 1120px;
    margin: 0 auto;
    padding: 24px 16px 32px;
    color: var(--text);
  }
  .viewers-back {
    color: var(--text-secondary);
    font-size: 13px;
  }
  .viewers-back:hover {
    color: var(--text);
  }
  h1 {
    margin: 12px 0 20px;
    font-size: 22px;
    font-weight: 600;
  }
  .viewers-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
    gap: 12px;
  }
  .viewer-choice {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: 10px;
    row-gap: 4px;
    padding: 14px;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .viewer-choice:hover {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  .viewer-choice:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .viewers-tool {
    margin-top: 20px;
    padding: 8px 14px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .viewers-tool:hover {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  .viewers-tool:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .viewer-tile {
    display: inline-flex;
    width: 28px;
    height: 28px;
  }
  .viewer-tile :global(svg) {
    width: 100%;
    height: 100%;
  }
  .viewer-name {
    font-weight: 600;
  }
  .viewer-formats {
    grid-column: 1 / -1;
    color: var(--text-secondary);
    font-size: 12px;
    overflow-wrap: anywhere;
  }
</style>
