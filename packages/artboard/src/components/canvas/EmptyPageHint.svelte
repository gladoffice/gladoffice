<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { isVideo } from '../../video/model'
  import { offersNewSizes } from '../../data/presets'
  import { resolveKind } from '../../export/html/kind'
  import { getEditorConfig } from '../config'
  import { openTemplateLibrary } from '../panels/tabs'
  import { connectSiteHref, offersConnectSite } from '../connect-site'

  /**
   * An empty page's hint over it, in page space (`height`: the page as drawn): what to do
   * first, a new design's sizes, and a Choose a template button that opens the template
   * library (docs/spec/editors/design.md, Empty states; an empty deck has its own,
   * ChooseTemplatePill); on a website, the link to one that exists already.
   */
  let { height }: { height: number } = $props()
  const video = $derived(isVideo(editor.doc))
  const offered = !!getEditorConfig().templates
  const choose = $derived(offered && !editor.masterView && resolveKind(editor.doc) !== 'deck')
</script>

<div class="artboard-empty-hint" style:width="{editor.doc.width}px" style:height="{height}px">
  <div style:transform="scale({1 / editor.zoom})">
    <div aria-hidden="true" class:artboard-empty-video={video}>
      <p class="artboard-empty-title">
        {video ? t('Your scene is empty') : t('Your page is empty')}
      </p>
      {#if video}
        <!-- a video's first screen (docs/spec/video.md, 1) -->
        <p class="artboard-empty-sub">
          {t(
            'Add text or drop a video. Scenes play one after the other; set their length on the timeline.',
          )}
        </p>
      {:else}
        <p class="artboard-empty-sub">
          {t('Press T for text, R for a rectangle — or drop an image here')}
        </p>
      {/if}
      <!-- keys a phone has not: a video's empty scene leaves them out on touch -->
      <p class="artboard-empty-sub" class:artboard-empty-keys={video}>
        {t('Right-click or press ⌘K for every command')}
      </p>
    </div>
    <!-- its presses are its own, not the canvas's marquee or pan -->
    {#if choose}
      <div
        class="artboard-empty-action"
        role="presentation"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          class="choose"
          data-command="canvas.Choose a template"
          onclick={openTemplateLibrary}>{t('Choose a template')}</button
        >
      </div>
    {/if}
    {#if offersConnectSite()}
      <div
        class="artboard-empty-action"
        role="presentation"
        onpointerdown={(e) => e.stopPropagation()}
      >
        <a
          class="connect"
          href={connectSiteHref()}
          target="_top"
          data-command="canvas.Connect an existing website…">{t('Connect an existing website…')}</a
        >
      </div>
    {/if}
    {#if offersNewSizes(editor.doc)}
      <!-- a new design's or video's size, one click away (presentation.md, New-document sizes) -->
      {#await import('./SizeChooser.svelte') then chooser}
        <div
          class="artboard-empty-action"
          role="presentation"
          onpointerdown={(e) => e.stopPropagation()}
        >
          <chooser.default />
        </div>
      {/await}
    {/if}
  </div>
</div>

<style>
  .choose {
    cursor: pointer;
    border-radius: 9999px;
    background-color: var(--color-brand-600);
    padding: 0.375rem 0.875rem;
    font: 600 12.5px/1.4 var(--font-sans);
    color: var(--color-on-brand);
  }

  .connect {
    font: 400 12.5px/1.5 var(--font-sans);
    color: var(--color-ink-500);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  @media (hover: hover) {
    .choose:hover {
      background-color: var(--color-brand-700);
    }

    .connect:hover {
      color: var(--color-ink-700);
    }
  }
</style>
