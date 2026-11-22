<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The library button right after Quick access (docs/spec/shell.md, Editor families ›
     Library button): Music's library button is the reference. -->
<script lang="ts">
  import type { Snippet } from 'svelte'
  import { menuBarStyles } from '../menu-bar-styles'

  let {
    label,
    tooltip,
    icon,
    href,
    onclick,
    disabled = false,
    data,
    command,
    popup,
    expanded,
  }: {
    /** the short label beside the icon */
    label: string
    /** the tooltip and accessible name */
    tooltip: string
    /** the inside of a stroked 24-unit `<svg>` */
    icon: Snippet
    /** an address makes the button a link (docs/spec/shell.md, Links to routes) */
    href?: string
    onclick?: (event: MouseEvent) => void
    disabled?: boolean
    /** a data attribute name put on the button, as `data-<name>` */
    data?: string
    /** the button's `data-command`, by which tests find it */
    command?: string
    /** what the button opens in place (a popover: 'dialog'), with whether it is open */
    popup?: 'dialog' | 'menu'
    expanded?: boolean
  } = $props()

  /** the name starts with the label it shows (WCAG 2.5.3; accessibility.md, Label in name) */
  const name = $derived(
    tooltip.toLocaleLowerCase().startsWith(label.toLocaleLowerCase())
      ? tooltip
      : `${label}: ${tooltip}`,
  )
  const hook = $derived({
    ...(data ? { [`data-${data}`]: '' } : {}),
    ...(command ? { 'data-command': command } : {}),
  })
</script>

{#snippet body()}
  <svg viewBox="0 0 24 24" aria-hidden="true">{@render icon()}</svg>
  <span class="gladoffice-library-button-label">{label}</span>
{/snippet}

{#if href}
  <a
    class="gladoffice-library-button"
    {@attach menuBarStyles}
    {href}
    aria-label={name}
    title={tooltip}
    {onclick}
    {...hook}>{@render body()}</a
  >
{:else}
  <button
    type="button"
    class="gladoffice-library-button"
    {@attach menuBarStyles}
    aria-label={name}
    title={tooltip}
    aria-haspopup={popup}
    aria-expanded={popup ? expanded : undefined}
    {disabled}
    {onclick}
    {...hook}>{@render body()}</button
  >
{/if}
