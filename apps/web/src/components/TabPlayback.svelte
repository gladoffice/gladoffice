<!-- SPDX-License-Identifier: Apache-2.0 -->
<!--
  The speaker of a tab whose editor controls its playback (docs/spec/shell.md, Playback
  control on the tab): a button beside the tab, drawn over the tab's slot for it, so no control
  nests inside the tab. A click pauses or plays on; a rest of the pointer, or the focus,
  opens the popover, whose code loads on first open.
-->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { icon } from '../icons'
  import { t } from '../i18n/runtime.svelte'
  import { controlPlayback, type Tab } from '../lib/workspace.svelte'
  import { FRAME_ESCAPE } from '../lib/tab-playback'

  let { tab }: { tab: Tab } = $props()

  /** the pointer rests this long before the popover opens */
  const OPEN_MS = 300
  /** the pointer may cross the gap to the popover in this time */
  const CLOSE_MS = 250

  type PanelView = typeof import('./TabPlaybackPanel.svelte').default
  let Panel = $state<PanelView>()
  let open = $state(false)
  let button = $state<HTMLButtonElement>()
  let panel = $state<HTMLElement>()
  let hovered = false
  let focused = false
  // Escape closed it: it stays closed until the pointer and the focus have left
  let dismissed = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const paused = $derived(!tab.playing && !!tab.playback?.paused)
  const panelId = $derived(`tab-playback-${tab.id}`)

  function show(): void {
    if (dismissed) return
    open = true
    if (!Panel) void import('./TabPlaybackPanel.svelte').then((module) => (Panel = module.default))
  }
  function settle(delay: number): void {
    clearTimeout(timer)
    if (!hovered && !focused) dismissed = false
    const want = hovered || focused
    if (want === open) return
    timer = setTimeout(() => (want ? show() : (open = false)), delay)
  }
  function within(target: EventTarget | null): boolean {
    return target instanceof Node && (!!button?.contains(target) || !!panel?.contains(target))
  }
  function pointer(over: boolean): void {
    // a new hover opens it again after an Escape
    if (over && !hovered) dismissed = false
    hovered = over
    settle(over ? OPEN_MS : CLOSE_MS)
  }
  function focusIn(): void {
    focused = true
    clearTimeout(timer)
    if (!open) show()
  }
  function focusOut(event: FocusEvent): void {
    if (within(event.relatedTarget)) return
    focused = false
    settle(0)
  }
  function keydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !open) return
    event.preventDefault()
    event.stopPropagation()
    clearTimeout(timer)
    dismissed = true
    open = false
    // the focus goes back to the speaker only from inside; else it stays where it is
    if (within(document.activeElement)) button?.focus()
  }
  // Escape closes it wherever the focus is, as long as it is open (a hover opened it)
  $effect(() => {
    if (!open) return
    document.addEventListener('keydown', keydown, true)
    // an editor frame keeps its keys: it tells the shell of an Escape
    const fromFrame = () => {
      clearTimeout(timer)
      dismissed = true
      open = false
    }
    window.addEventListener(FRAME_ESCAPE, fromFrame)
    return () => {
      document.removeEventListener('keydown', keydown, true)
      window.removeEventListener(FRAME_ESCAPE, fromFrame)
    }
  })
  $effect(() => () => clearTimeout(timer))
</script>

<button
  bind:this={button}
  type="button"
  class="tab-playback"
  class:is-paused={paused}
  data-playback={paused ? 'paused' : 'playing'}
  aria-label={t(paused ? 'resumePlaybackIn' : 'pausePlaybackIn', { name: tab.title })}
  aria-expanded={open}
  aria-controls={open ? panelId : undefined}
  onclick={(event) => {
    // the speaker never activates or switches its tab
    event.stopPropagation()
    controlPlayback(tab, { action: paused ? 'play' : 'pause' })
  }}
  onpointerdown={(event) => event.stopPropagation()}
  onpointerenter={() => pointer(true)}
  onpointerleave={() => pointer(false)}
  onfocus={focusIn}
  onblur={focusOut}
  onkeydown={keydown}>{@html trustedHtml(icon(paused ? 'paused' : 'playing'))}</button
>{#if open && Panel}<Panel
    {tab}
    id={panelId}
    anchor={button}
    bind:node={panel}
    onpointer={pointer}
    onfocusin={() => (focused = true)}
    onfocusout={focusOut}
    onkeydown={keydown}
  />{/if}
