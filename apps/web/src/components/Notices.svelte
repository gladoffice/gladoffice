<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { notices, dismiss, noticeText } from '../lib/notices.svelte'
  import { reportError } from '../lib/bug-report'
  import { activeTab } from '../lib/workspace.svelte'

  /**
   * An open dialog of the editor in front: it lives inside the editor's frame and cannot move
   * out of a notice's way, so the notices are a strip above the frame while it is open
   * (docs/spec/shell.md, Notices)
   */
  let strip = $state(false)
  $effect(() => {
    const frame =
      notices.length > 0 && activeTab()
        ? document.querySelector<HTMLIFrameElement>('.editor-panel:not([hidden]) > .editor-frame')
        : null
    if (!frame) {
      strip = false
      return
    }
    const look = () => {
      strip = !!frame.contentDocument?.querySelector('dialog[open]')
    }
    const observer = new MutationObserver(look)
    const watch = () => {
      observer.disconnect()
      const page = frame.contentDocument
      if (page)
        observer.observe(page, { subtree: true, childList: true, attributeFilter: ['open'] })
      look()
    }
    watch()
    // the frame's first, empty page gives way to the editor's
    frame.addEventListener('load', watch)
    return () => {
      observer.disconnect()
      frame.removeEventListener('load', watch)
    }
  })
</script>

<div id="notices" class="notices" class:notices-strip={strip} aria-live="polite">
  {#each notices as notice (notice.id)}
    <div class="notice" class:notice-error={notice.error} role={notice.error ? 'alert' : 'status'}>
      <span>{noticeText(notice.message)}</span>
      {#each notice.actions as action, index (index)}
        {#if 'href' in action}
          <a
            class="quiet-button"
            href={action.href}
            target="_blank"
            rel="noopener noreferrer"
            onclick={() => dismiss(notice.id)}>{noticeText(action.label)}</a
          >
        {:else}
          <button
            class="quiet-button"
            onclick={() => {
              action.run()
              dismiss(notice.id)
            }}>{noticeText(action.label)}</button
          >
        {/if}
      {/each}
      {#if notice.report}
        <!-- docs/spec/quality.md, Bug reports -->
        <button
          class="quiet-button"
          onclick={() =>
            void reportError({
              editor: activeTab()?.kind,
              message: noticeText(notice.message),
            })}>{t('copyErrorDetails')}</button
        >
      {/if}
      <button class="icon-button" aria-label={t('dismiss')} onclick={() => dismiss(notice.id)}
        >{@html trustedHtml(icon('close'))}</button
      >
    </div>
  {/each}
</div>
