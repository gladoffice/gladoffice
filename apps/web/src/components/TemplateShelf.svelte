<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Loaded after first paint: the template catalogue and gallery never weigh on
  // the shell's initial bundle.
  import '@gladoffice/artboard/styles.css'
  import {
    TemplateGallery,
    TemplateStrip,
    pickOnePerCategory,
    setLang,
    setTheme,
    type TemplateMeta,
  } from '@gladoffice/artboard/gallery'
  import { templateLibrary } from '@gladoffice/templates'
  import { icon } from '../icons'
  import { currentLang, t } from '../i18n/runtime.svelte'
  import { theme } from '../lib/theme.svelte'
  import { createTab } from '../lib/workspace.svelte'
  import { templateView } from '../template-view'

  // One template from each of the most used categories.
  const categories = [
    'presentation',
    'social-post',
    'poster',
    'flyer',
    'resume',
    'invitation',
    'infographic',
    'business-card',
  ]
  const items = $derived(
    pickOnePerCategory(templateLibrary.index, { categories, locale: currentLang() }),
  )
  let dialog = $state<HTMLDialogElement>()
  let galleryOpen = $state(false)

  $effect(() => void setLang(currentLang()))
  $effect(() => setTheme(theme.effective))

  function open(meta: TemplateMeta): void {
    dialog?.close()
    createTab('design', undefined, undefined, true, meta.id)
  }
  function seeAll(): void {
    galleryOpen = true
    dialog?.showModal()
  }
</script>

<section class="templates-section gladoffice-artboard" aria-label={t('templates')}>
  <TemplateStrip
    title={t('templates')}
    {items}
    library={templateLibrary}
    onOpen={open}
    total={templateLibrary.index.length}
    onSeeAll={seeAll}
    badges={templateView.badges}
  />
</section>

<dialog
  id="template-gallery"
  class="shell-dialog template-dialog"
  aria-label={t('templateGallery')}
  bind:this={dialog}
  onclose={() => (galleryOpen = false)}
>
  <div class="ai-dialog-heading">
    <h2>{t('templateGallery')}</h2>
    <button class="icon-button" aria-label={t('close')} onclick={() => dialog?.close()}
      >{@html icon('close')}</button
    >
  </div>
  {#if galleryOpen}
    <div class="gladoffice-artboard template-gallery-body">
      <TemplateGallery library={templateLibrary} onOpen={open} view={templateView} />
    </div>
  {/if}
</dialog>
