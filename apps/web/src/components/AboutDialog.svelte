<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // About GladOffice (docs/spec/shell.md, About): the version, the About and Privacy
  // pages in the interface language (docs/spec/site-pages.md), the licences shipped with
  // the site and the source.
  import { version } from '../brand'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { sitePagePath } from '../site-links'
  import { install, installEntryShown } from '../lib/install.svelte'

  let { open = $bindable(false) }: { open: boolean } = $props()
  let dialog = $state<HTMLDialogElement>()

  $effect(() => {
    if (open && dialog && !dialog.open) dialog.showModal()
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
  <p class="about-version" id="about-version">{t('versionLabel', { version })}</p>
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
  </ul>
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
