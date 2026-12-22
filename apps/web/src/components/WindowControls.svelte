<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The desktop window's own buttons at the end of the top bar, on Windows and Linux
     (docs/spec/shell.md, Header, The bar is the title bar; docs/spec/desktop.md, Window frame). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { onWindowMaximized, windowCommand } from '@gladoffice/platform'
  import { icon, movingIcon } from '../icons'
  import { t } from '../i18n/runtime.svelte'

  let maximized = $state(false)
  // the app's event, not the page's `resize`: a maximise restored at once may leave the page
  // the size it had, and then no `resize` comes
  $effect(() => {
    let heard = false
    const stop = onWindowMaximized((value) => {
      heard = true
      maximized = value
    })
    windowCommand<boolean>('is_maximized').then(
      (value) => {
        if (!heard) maximized = value
      },
      () => {},
    )
    return stop
  })
  const minimizeLabel = $derived(t('minimizeWindow'))
  const toggleLabel = $derived(t(maximized ? 'restoreWindow' : 'maximizeWindow'))
  const closeLabel = $derived(t('closeWindow'))
</script>

<div class="window-controls">
  <button
    class="window-control"
    type="button"
    aria-label={minimizeLabel}
    title={minimizeLabel}
    onclick={() => void windowCommand('minimize')}>{@html trustedHtml(icon('minimize'))}</button
  >
  <button
    class="window-control"
    type="button"
    aria-label={toggleLabel}
    title={toggleLabel}
    onclick={() => void windowCommand('toggle_maximize')}
    >{@html trustedHtml(icon(maximized ? 'restore' : 'maximize'))}</button
  >
  <button
    class="window-control window-close"
    type="button"
    aria-label={closeLabel}
    title={closeLabel}
    onclick={() => void windowCommand('close')}>{@html trustedHtml(movingIcon('close'))}</button
  >
</div>
