<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { t } from '../i18n/runtime.svelte'
  import { editorPageUrl } from '../editor-page-url'
  import { pageEditors } from '../page-editors'
  import { MOTION_CHANGE } from '@gladoffice/platform/motion-level'
  import ErrorReport from './ErrorReport.svelte'
  import {
    workspace,
    retryTab,
    mountInPage,
    downloadCaption,
    fileMenuState,
    type Tab,
  } from '../lib/workspace.svelte'
  import type { ShellToEditor } from '../protocol'

  let { tab }: { tab: Tab } = $props()
  const notLoaded = $derived(t(tab.failureSlow ? 'editorOpensSlowly' : 'editorLoadFailed'))
  // A panel never changes its tab or kind.
  const load = untrack(() => pageEditors[tab.kind])
  // Created once: changing an iframe's src or moving it would reload the editor.
  const src = editorPageUrl()
  let page = $state<HTMLElement>()

  // Mount once, when the container exists; theme or language changes reach the
  // editor through its handle, never by mounting it again.
  $effect(() => {
    const container = page
    if (load && container) untrack(() => void mountInPage(tab, container, load))
  })
  // Each frame hears its own tab's File menu offer (docs/spec/shell.md, New and Open with),
  // here per panel so a change to one tab resends only that tab's offer.
  $effect(() => {
    if (!tab.mounted) return
    const message: ShellToEditor = { type: 'file-menu', ...fileMenuState(tab) }
    untrack(() => tab.send(message))
  })
  // the frame's interface holds still as this page's does (docs/spec/shell.md, Interface motion)
  function markMotion() {
    const root = tab.frame?.contentDocument?.documentElement
    const level = document.documentElement.dataset.motion
    if (root && level) root.dataset.motion = level
  }
  $effect(() => {
    addEventListener(MOTION_CHANGE, markMotion)
    return () => removeEventListener(MOTION_CHANGE, markMotion)
  })
</script>

<div
  id="panel-{tab.id}"
  class="editor-panel"
  role="tabpanel"
  aria-labelledby="tab-{tab.id}"
  hidden={workspace.active !== tab.id}
>
  {#if typeof tab.failure === 'string' && tab.newerFormat}
    <!-- made with a newer GladOffice: nothing to retry or report, a newer version to get;
         loaded only for such a file (docs/spec/shell.md, A file of a newer version) -->
    {#await import('./NewerFileNotice.svelte') then notice}
      <notice.default name={tab.title} opened={false} />
    {/await}
  {:else if tab.failure && tab.failureLimit}
    <!-- a known browser limit, not a fault: nothing to retry or report (shell.md, Opening) -->
    <div class="editor-loading editor-error" role="status">
      <h2>{t('browserCannotOpenTitle', { name: tab.title })}</h2>
      <p dir="auto">{tab.failure}</p>
    </div>
  {:else if tab.failure}
    <div class="editor-loading editor-error" role="status">
      <h2>{t('couldNotOpenTitle', { name: tab.title })}</h2>
      <p dir="auto">{tab.failure === true ? notLoaded : tab.failure}</p>
      <button class="primary-button" onclick={() => retryTab(tab)}>{t('tryAgain')}</button>
      {#if !tab.failureInput}
        <ErrorReport
          error={() => ({
            editor: tab.kind,
            message: tab.failure === true ? (tab.failureMessage ?? notLoaded) : (tab.failure ?? ''),
            stack: tab.failureStack,
          })}
        />
      {/if}
    </div>
  {:else if !tab.mounted && !tab.openingProgress}
    <div class="editor-loading">
      <div class="editor-loading-status" role="status">
        <span class="spinner" aria-hidden="true"></span><span>{t('openingWorkspace')}</span>
      </div>
      {#if tab.download !== undefined}
        <!-- outside the live region, which would announce every step -->
        <div class="editor-download">
          <progress
            class="download-bar"
            aria-label={t('downloadingEditor', { name: t(`label_${tab.kind}`) })}
            max="100"
            value={tab.download * 100}
          ></progress>
          <span>{downloadCaption(tab)}</span>
        </div>
      {/if}
    </div>
  {/if}
  {#if tab.importSummary && (tab.kind === 'slides' || tab.kind === 'design')}
    <!-- in the chunk every session's first file loads (config/shared-helpers.ts, fileLock) -->
    {#await import('./ImportStrip.svelte') then strip}
      <strip.default {tab} />
    {/await}
  {/if}
  <!-- a newer file opened read-only: a newer major (SVG, 3D), or a newer minor an editor
       reports with no strip of its own (SVG, 3D; Slides and Design say it in theirs) -->
  {#if !tab.failure && (tab.newerFormat || (tab.importSummary?.newer && tab.kind !== 'slides' && tab.kind !== 'design'))}
    {#await import('./NewerFileNotice.svelte') then notice}
      <notice.default name={tab.title} opened />
    {/await}
  {/if}
  {#if tab.fontReport?.length}
    <!-- loaded with the first font report (docs/spec/fonts.md, Font substitution notice) -->
    {#await import('./FontNotice.svelte') then notice}
      <notice.default {tab} fonts={tab.fontReport} />
    {/await}
  {/if}
  {#await import('./EditorChoiceStrip.svelte') then strip}
    <strip.default {tab} />
  {/await}
  {#if tab.openElsewhere}
    <!-- the file is edited in another window (docs/spec/shell.md, Same file in several windows) -->
    {#await import('./OpenElsewhereStrip.svelte') then strip}
      <strip.default {tab} />
    {/await}
  {/if}
  {#if tab.link}
    <!-- loaded with the first linked tab (docs/spec/shell.md, Linked tabs) -->
    {#await import('./LinkedChip.svelte') then chip}
      <chip.default {tab} />
    {/await}
  {/if}
  {#if load}
    <div class="editor-page" data-editor-kind={tab.kind} bind:this={page}></div>
  {:else}
    <iframe
      class="editor-frame"
      allowfullscreen
      allow={tab.kind === 'slides'
        ? 'camera; clipboard-read; clipboard-write; fullscreen; microphone; window-management'
        : tab.kind === 'design'
          ? 'camera; clipboard-read; clipboard-write; fullscreen; microphone'
          : "camera 'none'; clipboard-read; clipboard-write; fullscreen; microphone"}
      data-editor-kind={tab.kind}
      title={t('editorFrameTitle', { kind: t(`label_${tab.kind}`), name: tab.title })}
      {src}
      onload={markMotion}
      bind:this={tab.frame}
    ></iframe>
  {/if}
</div>
