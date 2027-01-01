<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { plainClick } from '@gladoffice/ui/plain-click'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { tick, untrack } from 'svelte'
  import { messageForError } from '../file-kind'
  import '../i18n/en-late'
  import { t as shellText } from '../i18n/runtime.svelte'
  import { handFiles } from '../lib/handed-files'
  import { openHomePage, ui } from '../lib/ui.svelte'
  import { tools } from './registry'
  import { shortcuts } from './shortcuts'
  import { t } from './strings'
  import ToolFrame from './ToolFrame.svelte'
  import './tools.css'

  /** Batch convert's own glyph: there and back, so that it never reads as a browser's reload */
  const convertArcs = [
    ['path', { d: 'M4.48 9.26a8 8 0 0 1 15.04 0' }],
    ['path', { d: 'm15.9 7.57 3.62 1.69 1.69-3.62' }],
    ['path', { d: 'M19.52 14.74a8 8 0 0 1-15.04 0' }],
    ['path', { d: 'm8.1 16.43-3.62-1.69-1.69 3.62' }],
  ] as const

  /** The Tools page and its tools, in Home's place (docs/spec/tools.md); `part` is a tool's id */
  let { part = '' }: { part?: string } = $props()

  const tool = $derived(tools.find(({ id }) => id === part))
  let page = $state<HTMLElement>()

  $effect(() => {
    ui.pageTitle = tool ? t(`tool_${tool.id}`) : t('title')
  })
  $effect(() => () => (ui.pageTitle = ''))

  // a tool that opens from its tile has the focus on its heading, and the way back on its tile; the
  // page that opens leaves the focus alone, but for the address of a shortcut: a browser asks for a
  // file only after a click
  let last = untrack(() => part)
  $effect(() => {
    const [now, was] = [part, last]
    last = now
    const tile = tool ? undefined : now || was
    if (tool ? now === was : !tile) return
    void tick().then(() =>
      [...(page?.querySelectorAll<HTMLElement>(tile ? '[data-tile]' : 'h1') ?? [])]
        .find((element) => !tile || element.dataset.tile === tile)
        ?.focus(),
    )
  })

  const isFileDrag = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
  const drop = {
    ondragover(event: DragEvent) {
      if (!isFileDrag(event)) return
      event.preventDefault()
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
    },
    ondrop(event: DragEvent) {
      if (!isFileDrag(event)) return
      // handled here: the shell's drop leaves these files alone
      event.preventDefault()
      handFiles([...(event.dataTransfer?.files ?? [])])
      openHomePage('convert')
    },
  }
</script>

<div
  class="tools-page"
  bind:this={page}
  data-file-drop={tool ? undefined : ''}
  {...tool ? {} : drop}
>
  {#if tool}
    <!-- an address opened from elsewhere opens the tool anew; what is typed in it is kept -->
    {#key `${tool.id} ${ui.pageVisit}`}
      <ToolFrame id={tool.id} name={t(`tool_${tool.id}`)} wide={'wide' in tool}>
        {#await tool.load() then { default: Body }}
          <Body />
        {:catch error}
          <p class="tool-failure" role="alert">{t('failed', { error: messageForError(error) })}</p>
        {/await}
      </ToolFrame>
    {/key}
  {:else}
    <section class="tool wide" aria-labelledby="tools-title" data-tools>
      <a class="tool-back" href="#/home">{shellText('backToHome')}</a>
      <h1 id="tools-title" tabindex="-1">{t('title')}</h1>

      <h2 id="tools-files">{t('files')}</h2>
      <ul class="files" aria-labelledby="tools-files">
        <li class="large">
          <a class="tile" href="#/convert" data-tile="convert">
            <span class="icon"><Icon icon={convertArcs} size={28} strokeWidth={1.75} /></span>
            <span class="words">
              <strong>{shellText('label_convert')}</strong>
              <span>{shellText('description_convert')}</span>
            </span>
          </a>
        </li>
        {#each shortcuts as shortcut (shortcut.id)}
          <li>
            <a
              class="tile short"
              href={'href' in shortcut ? shortcut.href : `#/tools/${shortcut.id}`}
              data-tile={shortcut.id}
              onclick={(event) => {
                if (!('run' in shortcut) || !plainClick(event)) return
                event.preventDefault()
                void shortcut.run()
              }}
            >
              <span class="icon"><Icon icon={shortcut.icon} size={20} strokeWidth={1.75} /></span>
              <strong>{t(`short_${shortcut.id}`)}</strong>
            </a>
          </li>
        {/each}
      </ul>

      <h2 id="tools-everyday">{t('everyday')}</h2>
      <ul class="everyday" aria-labelledby="tools-everyday">
        {#each tools as { id, icon } (id)}
          <li>
            <a class="tile" href="#/tools/{id}" data-tile={id}>
              <span class="icon"><Icon {icon} size={24} strokeWidth={1.75} /></span>
              <span class="words">
                <strong>{t(`tool_${id}`)}</strong>
                <span>{t(`about_${id}`)}</span>
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  [data-tools] {
    container-type: inline-size;
  }
  .tools-page h2 {
    margin: 0 0 var(--space-4);
    color: var(--text-secondary);
    font-size: 14px;
    font-weight: 500;
  }
  ul {
    display: grid;
    gap: var(--space-4);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .files {
    margin-bottom: 40px;
  }
  /* Batch convert and the five shortcuts fill their rows at every number of columns */
  @container (min-width: 480px) {
    ul {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .large,
    .files > :last-child {
      grid-column: 1 / -1;
    }
  }
  @container (min-width: 720px) {
    ul {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .large {
      grid-area: span 2 / span 2;
    }
    .files > :last-child {
      grid-column: auto;
    }
  }
  @container (min-width: 960px) {
    ul {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .large {
      grid-area: auto / span 3;
    }
  }
  .tile {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    box-sizing: border-box;
    height: 100%;
    padding: var(--space-5);
    border: 1px solid var(--border);
    border-radius: var(--radius-12);
    background: var(--surface);
    color: var(--text);
    text-decoration: none;
  }
  .tile:hover {
    border-color: var(--border-hover);
    background: var(--bg-hover-subtle);
  }
  .large .tile {
    padding: var(--space-6);
  }
  .tile.short {
    gap: var(--space-4);
    min-height: 56px;
    padding-block: var(--space-4);
  }
  .tile.short strong {
    font-weight: 500;
  }
  .icon {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-12);
    background: color-mix(in srgb, var(--accent) 10%, transparent);
    color: var(--accent);
  }
  .short .icon {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-8);
  }
  .large .icon {
    width: 56px;
    height: 56px;
    border-radius: var(--radius-16);
  }
  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .words span {
    color: var(--text-secondary);
    font-size: 14px;
  }
  strong {
    font-weight: 600;
  }
  .large strong {
    font-size: 18px;
  }
</style>
