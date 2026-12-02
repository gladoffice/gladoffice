<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The desktop window's own buttons at the end of the top bar, on Windows and Linux
     (docs/spec/shell.md, Header, The bar is the title bar; docs/spec/desktop.md, Window frame). -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { platform, windowCommand } from '@gladoffice/platform'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'

  let maximized = $state(false)
  // every maximise or restore resizes the window, whoever asked for it
  function sync(): void {
    windowCommand<boolean>('is_maximized').then(
      (value) => (maximized = value),
      () => {},
    )
  }
  $effect(sync)
  async function toggle(): Promise<void> {
    await windowCommand('toggle_maximize')
    sync()
  }
  // a save's version still being made is kept before the window goes (git-folder.md,
  // Saving), waiting 10 s at most
  async function close(): Promise<void> {
    if (platform.gitFolder) {
      const made = import('../git-folder/shell').then((git) => git.versionsSettled())
      const limit = new Promise((resolve) => setTimeout(resolve, 10_000))
      await Promise.race([made.catch(() => undefined), limit])
    }
    await windowCommand('close')
  }
  const minimizeLabel = $derived(t('minimizeWindow'))
  const toggleLabel = $derived(t(maximized ? 'restoreWindow' : 'maximizeWindow'))
  const closeLabel = $derived(t('closeWindow'))
</script>

<svelte:window onresize={sync} />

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
    onclick={() => void toggle()}
    >{@html trustedHtml(icon(maximized ? 'restore' : 'maximize'))}</button
  >
  <button
    class="window-control window-close"
    type="button"
    aria-label={closeLabel}
    title={closeLabel}
    onclick={() => void close()}>{@html trustedHtml(icon('close'))}</button
  >
</div>
