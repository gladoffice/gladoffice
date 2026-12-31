<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Fonts the opened file shows in another face, below Docs, Sheets and Slides
     (docs/spec/fonts.md, Font substitution notice). Loaded only for a report that needs it. -->
<script lang="ts">
  import type { FontSubstitution } from '@gladoffice/platform'
  import { fontNoticeKey, needsFontNotice } from '@gladoffice/fonts/substitution'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { dismissFontNotice, fontNoticeDismissed } from '../font-notice'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import type { Tab } from '../lib/workspace.svelte'

  let { tab, fonts }: { tab: Tab; fonts: FontSubstitution[] } = $props()
  const key = $derived(fontNoticeKey(fonts))
  const id = $derived(tab.file?.id)
  const needed = $derived(needsFontNotice(fonts))
  let shown = $state(false)
  let open = $state(false)
  // the details list loads on its first use
  let details = $state<Promise<typeof import('./FontNoticeDetails.svelte')>>()

  $effect(() => {
    const [file, substituted] = [id, key]
    let live = true
    shown = false
    if (needed)
      void fontNoticeDismissed(file, substituted).then((dismissed) => {
        if (live) shown = !dismissed
      })
    return () => {
      live = false
    }
  })

  function toggle() {
    details ??= import('./FontNoticeDetails.svelte')
    open = !open
  }

  function dismiss() {
    shown = false
    void dismissFontNotice(id, key)
  }
</script>

{#if shown}
  <div
    class="import-strip font-notice"
    class:is-open={open}
    role="region"
    aria-label={t('fontNoticeLabel')}
    data-font-notice
  >
    <div class="import-strip-row">
      <span class="import-strip-icon" aria-hidden="true">{@html trustedHtml(icon('info'))}</span>
      <p>{t('fontNoticeText')}</p>
      <button class="quiet-button" aria-expanded={open} onclick={toggle}
        >{open ? t('importHideDetails') : t('importDetails')}</button
      >
      <button class="icon-button" aria-label={t('dismiss')} onclick={dismiss}
        >{@html trustedHtml(icon('close'))}</button
      >
    </div>
    {#if open && details}
      {#await details then list}
        <list.default {fonts} />
      {/await}
    {/if}
  </div>
{/if}
