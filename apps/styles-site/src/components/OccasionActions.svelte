<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // What the visitor can do with the occasion shown (docs/spec/styles-site.md, Today's style,
  // The occasion menu), the items that apply in three groups: change the template, open it in
  // GladOffice, its style. The status's menu (`menu`: menu items) and the calendar's day card,
  // which puts its own first change item (`extra`) before the others.
  import type { Snippet } from 'svelte'
  import CalendarIcon from './CalendarIcon.svelte'
  import GladMark from './GladMark.svelte'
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
    /** the default look and back to today; the day card shows them beside its template */
    changes?: boolean
  }
  const {
    strings,
    links,
    menu = false,
    id,
    onpick,
    extra,
    changes: withChanges = true,
  }: Props = $props()

  const fill = (text: string, name: string) => text.replace('{name}', name)
  const item = $derived(menu ? 'menuitem' : undefined)
  const current = $derived(occasion.current)
  const back = $derived(
    withChanges && occasion.mode !== 'today' && occasion.today ? occasion.today : null,
  )
  const change = $derived((withChanges && !!current) || !!back || !!links.calendar)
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
  {#if current && withChanges}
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
    <!-- the template in GladOffice: one row, its label, then Preview and the filled Use; each
         button's name says it in full, so a menu's row hides its label from screen readers -->
    <li class="g-open" role={menu ? 'none' : undefined}>
      <span class="occasion-open-label" aria-hidden={menu ? 'true' : undefined}
        ><GladMark />{fill(strings.templateIn, current.name)}</span
      >
      <span class="occasion-open-links">
        {@render open(links.preview, strings.preview, strings.previewNamed, false)}
        {@render open(links.use, strings.use, strings.useNamed, true)}
      </span>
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

{#snippet open(pattern: string, label: string, named: string, primary: boolean)}
  {@const name = fill(named, current!.name)}
  <a
    class="occasion-button"
    class:primary
    role={item}
    href={linkTo(pattern, current!.template)}
    target="_blank"
    rel="noopener noreferrer"
    title={name}
    aria-label="{name} ({strings.newTab})"
    onclick={onpick}>{label}</a
  >
{/snippet}
