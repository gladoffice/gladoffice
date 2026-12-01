<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A file made with a newer GladOffice (docs/spec/shell.md, A file of a newer version): the
     tab's panel when it could not open, or a strip above the editor when it opened read-only,
     both with a link to get the newer version: the Install dialog in a browser, Updates &
     storage (the updater) in the desktop app. -->
<script lang="ts">
  import { plainClick } from '@gladoffice/ui/plain-click'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { INSTALL_ROUTE } from '../install'
  import { appUpdatesEntry, installEntry, openInstall } from '../lib/install.svelte'

  let { name, opened }: { name: string; opened: boolean } = $props()
  const linked = installEntry() || appUpdatesEntry()

  function follow(event: MouseEvent): void {
    if (!plainClick(event)) return
    event.preventDefault()
    openInstall()
  }
</script>

{#snippet getLatest()}
  {#if linked}
    <a class="quiet-button" data-newer-file-get href={INSTALL_ROUTE} onclick={follow}
      >{t('newerFileGet')}</a
    >
  {/if}
{/snippet}

{#if opened}
  <div class="import-strip" role="region" aria-label={t('importNewerLabel')} data-newer-file>
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html trustedHtml(icon('info'))}</span>
      <p>{t('importNewer')}</p>
      {@render getLatest()}
    </div>
  </div>
{:else}
  <div class="editor-loading editor-error" role="status" data-newer-file>
    <h2>{t('newerFileTitle', { name })}</h2>
    <p>{t('newerFile')}</p>
    {@render getLatest()}
  </div>
{/if}
