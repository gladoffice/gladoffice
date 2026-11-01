<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // What the visitor can do with the occasion shown (docs/spec/styles-site.md, Today's style,
  // The occasion menu), the items that apply in three groups: change the template, open it in
  // GladOffice, its style. The status's menu (`menu`: menu items) and the calendar's day card,
  // which puts its own first change item (`extra`) before the others.
  import type { Snippet } from 'svelte'
  import CalendarIcon from './CalendarIcon.svelte'
  import {
    linkTo,
    occasion,
    type OccasionLinks,
    type OccasionStrings,
  } from '../lib/occasion.svelte'

  interface Props {
    strings: OccasionStrings
    links: OccasionLinks
    /** items of a menu (role menu, menuitem) */
    menu?: boolean
    id?: string
    /** after an item is used (the menu closes) */
    onpick?: () => void
    /** the day card's own first change item, an <li class="g-change"> */
    extra?: Snippet
  }
  const { strings, links, menu = false, id, onpick, extra }: Props = $props()

  const fill = (text: string, name: string) => text.replace('{name}', name)
  const item = $derived(menu ? 'menuitem' : undefined)
  const current = $derived(occasion.current)
  const back = $derived(occasion.mode !== 'today' && occasion.today ? occasion.today : null)
  const change = $derived(!!current || !!back || !!links.calendar)
  const pick = (action: () => void) => () => {
    action()
    onpick?.()
  }
</script>

<ul
  class="occasion-actions"
  class:menu
  role={menu ? 'menu' : undefined}
  aria-label={menu ? strings.menu : undefined}
  {id}
>
  {@render extra?.()}
  {#if current}
    <li class="g-change" role={menu ? 'none' : undefined}>
      <button
        type="button"
        class="occasion-item"
        role={item}
        onclick={pick(() => occasion.useNone())}>{strings.useNone}</button
      >
    </li>
  {/if}
  {#if back}
    <li class="g-change" role={menu ? 'none' : undefined}>
      <button
        type="button"
        class="occasion-item"
        class:primary={!current}
        role={item}
        onclick={pick(() => occasion.backToToday())}>{fill(strings.backToToday, back.name)}</button
      >
    </li>
  {/if}
  {#if links.calendar}
    <li class="g-change" role={menu ? 'none' : undefined}>
      <a class="occasion-item with-icon" role={item} href={links.calendar}
        ><CalendarIcon /><span>{strings.calendar}</span></a
      >
    </li>
  {/if}
  {#if current}
    {#if change}<li class="occasion-sep sep-open" role="separator"></li>{/if}
    <li class="g-open" role={menu ? 'none' : undefined}>
      <a
        class="occasion-item two-line"
        role={item}
        href={linkTo(links.preview, current.template)}
        target="_blank"
        rel="noopener noreferrer"
        onclick={onpick}
        ><span class="occasion-label">{strings.preview}</span>
        <span class="occasion-sub">{fill(strings.template, current.name)}</span><span class="sr">
          ({strings.newTab})</span
        ></a
      >
    </li>
    <li class="g-open" role={menu ? 'none' : undefined}>
      <a
        class="occasion-item two-line primary"
        role={item}
        href={linkTo(links.use, current.template)}
        target="_blank"
        rel="noopener noreferrer"
        onclick={onpick}
        ><span class="occasion-label">{strings.use}</span>
        <span class="occasion-sub">{fill(strings.template, current.name)}</span><span class="sr">
          ({strings.newTab})</span
        ></a
      >
    </li>
    {#if current.style}
      <li class="occasion-sep sep-style" role="separator"></li>
      <li class="g-style" role={menu ? 'none' : undefined}>
        <a
          class="occasion-item occasion-style"
          role={item}
          href={linkTo(links.style, current.style)}>{fill(strings.style, current.styleName)}</a
        >
      </li>
    {/if}
  {/if}
</ul>
