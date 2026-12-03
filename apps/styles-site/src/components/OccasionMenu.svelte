<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // The occasion status and its menu (docs/spec/styles-site.md, Today's style, The occasion
  // menu): beside Home's search box (the top bar has none), the status then the menu's first
  // line. The status and the icon are one link to the calendar;
  // the menu opens on mouse hover and keyboard focus, the arrow keys move into it, Escape, a
  // click outside and focus leaving close it. A tap simply follows the link. Nothing without
  // JavaScript.
  import { onMount, tick } from 'svelte'
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { occasion, type OccasionLinks, type OccasionStrings } from '../lib/occasion.svelte'
  import CalendarIcon from './CalendarIcon.svelte'
  import OccasionActions from './OccasionActions.svelte'

  interface Props {
    lang: string
    strings: OccasionStrings
    links: OccasionLinks
  }
  const { lang, strings, links }: Props = $props()

  const propsId = $props.id()
  const uid = `occasion-${propsId}`
  let open = $state(false)
  let root = $state<HTMLElement>()
  let link = $state<HTMLAnchorElement>()

  const fill = (text: string, name: string) => text.replace('{name}', name)
  const status = $derived(
    !occasion.current
      ? ''
      : fill(occasion.mode === 'today' ? strings.usingToday : strings.using, occasion.current.name),
  )

  onMount(() => {
    void occasion.init(lang)
    // Escape also closes a menu opened by hovering, with the focus elsewhere
    const escape = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape' && !root?.contains(document.activeElement)) close()
    }
    const offPress = onPressOutside(
      () => root,
      () => {
        if (open && root) close()
      },
      { capture: false, doc: document },
    )
    document.addEventListener('keydown', escape)
    return () => {
      offPress()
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
  /** focus handed back to the link (Escape) does not reopen the menu */
  let refocusing = false
  function close(refocus = false) {
    open = false
    if (!refocus) return
    refocusing = true
    link?.focus()
    refocusing = false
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
    } else if (e.target === link && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault()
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
    bind:this={root}
    role="presentation"
    onpointerenter={(e) => e.pointerType === 'mouse' && show()}
    onpointerleave={(e) => e.pointerType === 'mouse' && close()}
    onfocusout={(e) => {
      if (!root?.contains(e.relatedTarget as Node | null)) close()
    }}
    {onkeydown}
  >
    <a
      class="occasion-link"
      class:icon-only={!status}
      bind:this={link}
      href={links.calendarPage}
      title={strings.openCalendar}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={uid}
      onfocus={() => !refocusing && link?.matches(':focus-visible') && show()}
    >
      {#if status}
        <span class="occasion-status">
          <span class="occasion-long">{status}</span>
          <span class="occasion-short">{fill(strings.short, occasion.current!.name)}</span>
        </span>
      {/if}
      <span class="occasion-icon"><CalendarIcon /></span>
      <span class="sr">{strings.openCalendar}</span>
    </a>
    <div class="occasion-pop" hidden={!open}>
      <!-- beside the icon the status says it already, but a phone hides it there -->
      <p class="occasion-head" class:beside={!!status}>{status || strings.noneInUse}</p>
      <OccasionActions {strings} {links} menu id={uid} onpick={() => close()} />
    </div>
  </div>
{/if}
