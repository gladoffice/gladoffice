<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Install GladOffice (docs/spec/shell.md, Install): the browser's own prompt where it
  // offers one, the reader's steps first and the other browsers' in a disclosure.
  // Loaded only when first opened.
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { detectPlatform, guideFor, guideOrder } from '../install'
  import { install, promptInstall } from '../lib/install.svelte'

  let dialog = $state<HTMLDialogElement>()
  const [mine, ...others] = guideOrder(guideFor(detectPlatform(navigator)))

  $effect(() => {
    if (install.open && dialog && !dialog.open) dialog.showModal()
  })

  async function installNow(): Promise<void> {
    if (await promptInstall()) dialog?.close()
  }
</script>

<dialog
  id="install-dialog"
  class="shell-dialog install-dialog"
  aria-labelledby="install-title"
  bind:this={dialog}
  onclose={() => (install.open = false)}
>
  <div class="ai-dialog-heading">
    <h2 id="install-title">{t('installTitle')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html icon('close')}</button
    >
  </div>
  <p>{t('installIntro')}</p>
  {#if install.prompt}
    <button id="install-now" class="primary-button install-now" onclick={() => void installNow()}
      >{@html icon('install')}{t('installNow')}</button
    >
  {/if}
  <section
    class="install-guide"
    id="install-guide-mine"
    data-guide={mine}
    aria-labelledby="install-mine"
  >
    <h3 id="install-mine">{t('installYourBrowser')} · {t(`guideTitle_${mine}`)}</h3>
    <p>{t(`guideSteps_${mine}`)}</p>
  </section>
  <p class="install-offline">{t('installOffline')}</p>
  <details class="install-others">
    <summary>{t('installOtherBrowsers')}</summary>
    <dl>
      {#each others as guide (guide)}
        <dt data-guide={guide}>{t(`guideTitle_${guide}`)}</dt>
        <dd>{t(`guideSteps_${guide}`)}</dd>
      {/each}
    </dl>
  </details>
</dialog>
