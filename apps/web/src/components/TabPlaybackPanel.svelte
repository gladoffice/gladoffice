<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The tab's playback popover (docs/spec/shell.md, Playback control on the tab): Play or Pause,
  Stop, a position slider that seeks, and the time. In the top layer, below the speaker, so
  the strip's scrolling never clips it. Loaded on first open (with the `file-lock` chunk).
-->
<script lang="ts">
  import { dropdownOf } from '@gladoffice/ui/menu-position'
  import { t } from '../i18n/runtime.svelte'
  import '../i18n/en-late'
  import { clock } from '../lib/tab-playback'
  import { controlPlayback, type Tab } from '../lib/workspace.svelte'

  let {
    tab,
    id,
    anchor,
    node = $bindable(),
    onpointer,
    onfocusin,
    onfocusout,
    onkeydown,
  }: {
    tab: Tab
    id: string
    anchor: HTMLElement | undefined
    node?: HTMLElement
    onpointer(over: boolean): void
    onfocusin(): void
    onfocusout(event: FocusEvent): void
    onkeydown(event: KeyboardEvent): void
  } = $props()

  const length = $derived(tab.playback?.length ?? 0)
  const canSeek = $derived(!!tab.playback?.seekable && length > 0)
  // while the slider is dragged it shows the hand's value, not the editor's late report
  let dragged = $state<number>()
  const position = $derived(dragged ?? tab.playback?.position ?? 0)

  /** a drag's inputs, at most 10 seeks a second: the latest value wins */
  const SEEK_MS = 100
  let sentAt = -Infinity
  let pending: ReturnType<typeof setTimeout> | undefined
  let want = 0
  let released = false
  function send(): void {
    clearTimeout(pending)
    pending = undefined
    sentAt = Date.now()
    controlPlayback(tab, { action: 'seek', position: want })
    if (released) {
      released = false
      dragged = undefined
    }
  }
  function seek(value: number): void {
    dragged = want = value
    if (pending !== undefined) return
    const wait = sentAt + SEEK_MS - Date.now()
    if (wait <= 0) send()
    else pending = setTimeout(send, wait)
  }
  // the popover closes with a seek still waiting for the limit: it goes now, not lost
  $effect(() => () => {
    if (pending !== undefined) send()
  })
  function place(panel: HTMLElement): () => void {
    try {
      panel.showPopover?.()
    } catch {
      // a browser without popovers shows it in place
    }
    return dropdownOf(anchor)(panel)
  }
</script>

<!-- the group only follows the pointer and the focus for its speaker's open and close, and
     its Escape; its controls are the buttons and the slider inside -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={node}
  {id}
  class="tab-playback-panel"
  popover="manual"
  role="group"
  aria-label={t('playbackIn', { name: tab.title })}
  {@attach place}
  onpointerenter={() => onpointer(true)}
  onpointerleave={() => onpointer(false)}
  {onfocusin}
  {onfocusout}
  {onkeydown}
>
  <button
    type="button"
    class="tab-playback-toggle"
    aria-label={t(tab.playing ? 'playbackPause' : 'playbackPlay')}
    title={t(tab.playing ? 'playbackPause' : 'playbackPlay')}
    onclick={() => controlPlayback(tab, { action: tab.playing ? 'pause' : 'play' })}
    ><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"
      >{#if tab.playing}<rect x="6" y="5" width="4" height="14" rx="1" /><rect
          x="14"
          y="5"
          width="4"
          height="14"
          rx="1"
        />{:else}<path
          d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"
        />{/if}</svg
    ></button
  >
  <button
    type="button"
    class="tab-playback-stop"
    aria-label={t('playbackStop')}
    title={t('playbackStop')}
    onclick={() => controlPlayback(tab, { action: 'stop' })}
    ><svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"
      ><rect x="6" y="6" width="12" height="12" rx="1.5" /></svg
    ></button
  >
  <input
    class="tab-playback-seek"
    type="range"
    min="0"
    max={length || 1}
    step="any"
    value={position}
    disabled={!canSeek}
    aria-label={t('playbackPosition')}
    aria-valuetext={t('playbackPositionOf', { position: clock(position), length: clock(length) })}
    oninput={(event) => seek(Number(event.currentTarget.value))}
    onchange={() => {
      // the hand let go: a value still waiting goes with the next turn of the limit, and the
      // slider shows the editor's reports again once it has gone
      if (pending === undefined) dragged = undefined
      else released = true
    }}
  />
  <span class="tab-playback-time" dir="ltr"
    >{clock(position)}{#if length}&nbsp;/&nbsp;{clock(length)}{/if}</span
  >
</div>
