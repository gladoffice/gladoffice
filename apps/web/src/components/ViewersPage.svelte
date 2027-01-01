<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  // The Other viewers/editors page (docs/spec/viewers.md, Shell): loaded the first time it
  // opens, shown in Home's place. Choosing a viewer asks for a file of its formats; an editor
  // starts a new document too.
  import { plainClick } from '@gladoffice/ui/plain-click'
  import type { EditorKind } from '@gladoffice/platform'
  import { editors, homeCategories, pageViewers } from '../file-kind'
  import { fileTile } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { createNew } from '../lib/new-link.svelte'
  import { ui } from '../lib/ui.svelte'
  import { activate, openFilesIn } from '../lib/workspace.svelte'
  import { newCardRoute } from '../new-links'
  import { homeCardRegistry } from '../shell-registry'

  const pageEditors = homeCategories.filter(({ id }) =>
    homeCardRegistry.some((card) => card.id === id && 'page' in card),
  )

  function home(event: MouseEvent): void {
    if (!plainClick(event)) return
    event.preventDefault()
    ui.page = undefined
    activate('home')
  }
</script>

{#snippet about(kind: EditorKind)}
  {@const extensions = editors[kind].extensions}
  <span class="viewer-tile">{@html trustedHtml(fileTile(kind))}</span>
  <span class="viewer-name" id="viewer-name-{kind}">{t(`label_${kind}`)}</span>
  <!-- the hex viewer has no formats of its own: it opens any file -->
  <span class="viewer-formats"
    >{extensions.length
      ? extensions.map((extension) => `.${extension}`).join(' ')
      : t('viewersOpenAsHex')}</span
  >
{/snippet}

<div class="viewers-panel">
  <section class="viewers-page" aria-labelledby="viewers-page-title">
    <a class="viewers-back" href="#/home" onclick={home}>{t('backToHome')}</a>
    <h1 id="viewers-page-title">{t('label_viewers')}</h1>
    <div class="viewers-grid">
      {#each pageEditors as category (category.id)}
        {@const { id, kind } = category}
        <div class="viewer-choice {kind}" role="group" aria-labelledby="viewer-name-{kind}">
          {@render about(kind)}
          <span class="viewer-actions">
            <a
              href={newCardRoute(id)}
              data-command="home.new.{id}"
              data-opens-document
              onclick={(event) => {
                if (!plainClick(event)) return
                event.preventDefault()
                createNew(category)
              }}>{t(`action_${id}`)}</a
            >
            <button type="button" onclick={() => void openFilesIn(kind)}>{t('openFile')}</button>
          </span>
        </div>
      {/each}
      {#each pageViewers as kind (kind)}
        <button type="button" class="viewer-choice {kind}" onclick={() => void openFilesIn(kind)}>
          {@render about(kind)}
        </button>
      {/each}
    </div>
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
    align-content: start;
    column-gap: 10px;
    row-gap: 4px;
    padding: 14px;
    border: 1px solid var(--border);
    border-radius: 11px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
  }
  button.viewer-choice {
    cursor: pointer;
  }
  button.viewer-choice:hover {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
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
  .viewer-actions {
    display: flex;
    flex-wrap: wrap;
    grid-column: 1 / -1;
    gap: 8px;
    margin-top: 4px;
  }
  .viewer-actions > * {
    padding: 5px 10px;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 12px;
    text-decoration: none;
    cursor: pointer;
  }
  @media (pointer: coarse) {
    .viewer-actions > * {
      display: inline-flex;
      align-items: center;
      min-height: 44px;
    }
  }
  .viewer-actions > :hover {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
</style>
