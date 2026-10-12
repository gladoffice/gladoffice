<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- A dialog body fetched on first open (editors.md, Sheets chrome, First open). Until
     it arrives the dimmed backdrop shows, busy; Escape or a click on it cancels. -->
<script lang="ts" generics="Props extends Record<string, unknown>">
  import type { Component } from 'svelte'
  import { getChrome } from '../context'

  let { load, props }: { load: () => Promise<{ default: Component<Props> }>; props: Props } =
    $props()

  const chrome = getChrome()
  const body = $derived(
    load().catch((error: unknown) => {
      // offline before the chunk was cached: nothing to show, the dialog closes
      console.error(error)
      chrome.closeDialog()
      return new Promise<never>(() => {})
    }),
  )

  function cancelOnEscape(_node: HTMLElement) {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      chrome.closeDialog()
    }
    window.addEventListener('keydown', onKey)
    return { destroy: () => window.removeEventListener('keydown', onKey) }
  }
</script>

{#await body}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div
    class="dialog-backdrop"
    aria-busy="true"
    use:cancelOnEscape
    onclick={chrome.closeDialog}
  ></div>
{:then { default: Body }}
  <Body {...props} />
{/await}
