<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onPressOutside } from '@gladoffice/ui/popover-dismiss'
  import { tick } from 'svelte'
  import { menuAt, submenuOf } from '@gladoffice/ui/menu-position'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { MAX_HEADING_LEVEL } from '@gladoffice/docs-core/editor/nav-outline'
  import type { HeadingRef } from '@gladoffice/docs-core/editor/headings'
  let {
    x,
    y,
    heading,
    canEdit,
    maxLevel,
    lang,
    onClose,
    onAction,
    onShowLevels,
  }: {
    x: number
    y: number
    heading: HeadingRef
    canEdit: boolean
    maxLevel: number
    lang: Lang
    onClose(): void
    onAction(action: string): void
    onShowLevels(level: number): void
  } = $props()
  let root: HTMLDivElement
  let levelsTrigger = $state<HTMLButtonElement>()
  let levels = $state(false)
  const t = (key: StringKey) => translate(lang, key)
  const actions: { id: string; key: StringKey; edit?: boolean; separator?: boolean }[] = [
    { id: 'promote', key: 'appNavPromote', edit: true },
    { id: 'demote', key: 'appNavDemote', edit: true, separator: true },
    { id: 'before', key: 'appNavNewBefore', edit: true },
    { id: 'after', key: 'appNavNewAfter', edit: true },
    { id: 'delete', key: 'appNavDelete', edit: true, separator: true },
    { id: 'select', key: 'appNavSelectContent', separator: true },
    { id: 'expand', key: 'appNavExpandAll' },
    { id: 'collapse', key: 'appNavCollapseAll' },
  ]
  $effect(() => {
    void x
    void y
    let alive = true
    void tick().then(() => {
      if (!alive || !root) return
      root.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
    })
    return () => {
      alive = false
    }
  })
  $effect(() =>
    onPressOutside(
      () => root,
      () => onClose(),
      { event: 'mousedown', capture: false, blur: true },
    ),
  )
  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      onClose()
    }
    if (
      !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ||
      !root?.contains(e.target as Node)
    )
      return
    e.preventDefault()
    const buttons = [...root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next =
      e.key === 'Home'
        ? 0
        : e.key === 'End'
          ? buttons.length - 1
          : (at + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
</script>

<svelte:window onkeydown={keydown} />
<div
  bind:this={root}
  class="ctx-menu nav-menu"
  role="menu"
  tabindex="-1"
  {@attach menuAt({ x, y })}
  oncontextmenu={(e) => e.preventDefault()}
>
  {#each actions.filter((a) => !a.edit || canEdit) as action (action.id)}
    <button
      type="button"
      role="menuitem"
      class="ctx-item"
      disabled={(action.id === 'promote' && heading.level <= 1) ||
        (action.id === 'demote' && heading.level >= MAX_HEADING_LEVEL)}
      onmouseenter={() => (levels = false)}
      onclick={() => {
        onAction(action.id)
        onClose()
      }}><span class="ctx-label">{t(action.key)}</span></button
    >
    {#if action.separator}<div class="ctx-sep" role="separator"></div>{/if}
  {/each}
  <div class="ctx-item-wrap" role="presentation" onmouseleave={() => (levels = false)}>
    <button
      type="button"
      role="menuitem"
      class="ctx-item"
      aria-haspopup="menu"
      aria-expanded={levels}
      bind:this={levelsTrigger}
      onmouseenter={() => (levels = true)}
      onclick={() => (levels = true)}
      ><span class="ctx-label">{t('appNavShowLevels')}</span><span class="ctx-arrow">›</span
      ></button
    >
    {#if levels}
      <div class="ctx-submenu" role="menu" {@attach submenuOf(levelsTrigger)}>
        {#each Array.from({ length: MAX_HEADING_LEVEL }, (_, k) => k + 1) as n}
          <button
            type="button"
            role="menuitemradio"
            aria-checked={n === maxLevel}
            class:ctx-item-strong={n === maxLevel}
            class="ctx-item"
            onclick={() => {
              onShowLevels(n)
              onClose()
            }}><span class="ctx-label">{translate(lang, 'appNavShowLevel', { n })}</span></button
          >
        {/each}
      </div>
    {/if}
  </div>
</div>
