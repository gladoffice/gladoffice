<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The occasion status and its gear menu (docs/spec/styles-site.md, Today's style, The
  // occasion menu): beside Home's search box, or the gear alone in the top bar (`bar`), the
  // status then the menu's first line. Opens on hover, keyboard focus, Enter, Space and a
  // tap; Escape, a click outside and focus leaving close it. Nothing without JavaScript.
  import { onMount, tick } from 'svelte'
  import { occasion, type OccasionLinks, type OccasionStrings } from '../lib/occasion.svelte'
  import OccasionActions from './OccasionActions.svelte'

  interface Props {
    lang: string
    strings: OccasionStrings
    links: OccasionLinks
    /** the top bar's gear: no status beside it */
    bar?: boolean
  }
  const { lang, strings, links, bar = false }: Props = $props()

  const uid = `occasion-${Math.random().toString(36).slice(2, 8)}`
  let open = $state(false)
  /** opened by a click, a tap or the keyboard: hovering away keeps it open */
  let pinned = false
  let root = $state<HTMLElement>()
  let button = $state<HTMLButtonElement>()

  const fill = (text: string, name: string) => text.replace('{name}', name)
  const status = $derived(
    !occasion.current
      ? ''
      : fill(occasion.mode === 'today' ? strings.usingToday : strings.using, occasion.current.name),
  )

  onMount(() => {
    void occasion.init(lang)
    const away = (e: PointerEvent) => {
      if (open && root && !root.contains(e.target as Node)) close()
    }
    // Escape also closes a menu opened by hovering, with the focus elsewhere
    const escape = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape' && !root?.contains(document.activeElement)) close()
    }
    document.addEventListener('pointerdown', away)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', away)
      document.removeEventListener('keydown', escape)
    }
  })

  const items = () => [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])]
  async function show(focus?: 'first' | 'last') {
    open = true
    if (!focus) return
    await tick()
    const list = items()
    list[focus === 'first' ? 0 : list.length - 1]?.focus()
  }
  /** focus handed back to the gear (Escape) does not reopen the menu */
  let refocusing = false
  function close(refocus = false) {
    open = false
    pinned = false
    if (!refocus) return
    refocusing = true
    button?.focus()
    refocusing = false
  }
  function onclick(e: MouseEvent) {
    if (open && pinned) return close()
    pinned = true
    // Enter or Space (a click without a pointer): into the menu
    void show(e.detail === 0 ? 'first' : undefined)
  }
  function onkeydown(e: KeyboardEvent) {
    const list = items()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const go = (i: number) => {
      e.preventDefault()
      list[(i + list.length) % list.length]?.focus()
    }
    if (e.key === 'Escape' && open) {
      e.preventDefault()
      close(true)
    } else if (e.target === button && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
      pinned = true
      void show(e.key === 'ArrowDown' ? 'first' : 'last')
    } else if (at >= 0 && e.key === 'ArrowDown') go(at + 1)
    else if (at >= 0 && e.key === 'ArrowUp') go(at - 1)
    else if (at >= 0 && e.key === 'Home') go(0)
    else if (at >= 0 && e.key === 'End') go(list.length - 1)
  }
</script>

{#if occasion.ready}
  <div
    class="occasion"
    class:in-bar={bar}
    bind:this={root}
    role="presentation"
    onpointerenter={(e) => e.pointerType === 'mouse' && show()}
    onpointerleave={(e) => e.pointerType === 'mouse' && !pinned && close()}
    onfocusout={(e) => {
      if (!root?.contains(e.relatedTarget as Node | null)) close()
    }}
    {onkeydown}
  >
    {#if !bar && status}
      <p class="occasion-status">
        <span class="occasion-long">{status}</span>
        <span class="occasion-short" aria-hidden="true"
          >{fill(strings.short, occasion.current!.name)}</span
        >
      </p>
    {/if}
    <button
      type="button"
      class="icon-button occasion-gear"
      bind:this={button}
      aria-label={strings.menu}
      title={strings.menu}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={uid}
      {onclick}
      onfocus={() => !refocusing && button?.matches(':focus-visible') && show()}
    >
      <svg
        viewBox="0 0 24 24"
        width="20"
        height="20"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        ><circle cx="12" cy="12" r="8.2" stroke-width="3" stroke-dasharray="3.22 3.22"
        ></circle><circle cx="12" cy="12" r="6" stroke-width="2"></circle><circle
          cx="12"
          cy="12"
          r="2.2"
          stroke-width="1.8"
        ></circle></svg
      >
    </button>
    <div class="occasion-pop" hidden={!open}>
      <!-- beside the gear the status says it already, but a phone hides it there -->
      <p class="occasion-head" class:beside={!bar && !!status}>{status || strings.noneInUse}</p>
      <OccasionActions {strings} {links} menu id={uid} onpick={() => close()} />
    </div>
  </div>
{/if}
