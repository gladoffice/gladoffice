<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // About GladOffice (docs/spec/shell.md, About): the version, the About and Privacy
  // pages in the interface language (docs/spec/site-pages.md), the licences shipped with
  // the site and the source.
  import { releaseName, version } from '../brand'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { sitePagePath } from '../site-links'
  import { install, installEntryShown } from '../lib/install.svelte'
  import { offlineFilesSize, removeOfflineFiles } from '../lib/offline-files'
  import { formatBytes } from '../file-kind'
  import { htmlLang } from '@gladoffice/i18n'

  let { open = $bindable(false) }: { open: boolean } = $props()
  let dialog = $state<HTMLDialogElement>()

  // what the converter and OCR caches hold (docs/spec/shell.md, Offline files)
  let offlineBytes = $state(0)

  $effect(() => {
    if (open && dialog && !dialog.open) dialog.showModal()
  })
  $effect(() => {
    if (open) void offlineFilesSize().then((bytes) => (offlineBytes = bytes))
  })
</script>

<dialog
  id="about-dialog"
  class="shell-dialog about-dialog"
  aria-labelledby="about-title"
  bind:this={dialog}
  onclose={() => (open = false)}
>
  <div class="ai-dialog-heading">
    <h2 id="about-title">{t('aboutGladOffice')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html icon('close')}</button
    >
  </div>
  <p class="about-version" id="about-version">
    {t('versionLabel', { version })}
    {#if releaseName(version)}<span class="about-release" id="about-release"
        >{releaseName(version)}</span
      >{/if}
  </p>
  <p>{t('aboutText')}</p>
  <ul class="about-links">
    <li>
      <a
        id="about-page-link"
        href={sitePagePath('about', currentLang())}
        target="_blank"
        rel="noopener">{t('aboutPageLink')}</a
      >
    </li>
    <li>
      <a
        id="privacy-page-link"
        href={sitePagePath('privacy', currentLang())}
        target="_blank"
        rel="noopener">{t('privacyLink')}</a
      >
    </li>
    <li><a href="licenses/LICENSE" target="_blank" rel="noopener">{t('licenseLink')}</a></li>
    <li>
      <a href="licenses/THIRD-PARTY-NOTICES.txt" target="_blank" rel="noopener"
        >{t('thirdPartyNotices')}</a
      >
    </li>
    <li>
      <a href="https://github.com/gladoffice/gladoffice" target="_blank" rel="noopener noreferrer"
        >{t('sourceCode')}</a
      >
    </li>
    <li>
      <a
        id="licenses-page-link"
        href={sitePagePath('licenses', currentLang())}
        target="_blank"
        rel="noopener">{t('licensesLink')}</a
      >
    </li>
  </ul>
  {#if offlineBytes > 0}
    <p class="about-offline" id="about-offline">
      <span>{t('offlineFiles', { size: formatBytes(offlineBytes, htmlLang(currentLang())) })}</span>
      <button
        id="about-offline-remove"
        class="quiet-button"
        onclick={async () => {
          await removeOfflineFiles()
          offlineBytes = await offlineFilesSize()
        }}>{t('removeOfflineFiles')}</button
      >
    </p>
  {/if}
  {#if installEntryShown()}
    <button
      id="about-install"
      class="quiet-button about-install"
      onclick={() => {
        dialog?.close()
        install.open = true
      }}>{@html icon('install')}{t('installApp')}</button
    >
  {/if}
</dialog>
