<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { tick } from 'svelte'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import type { Ease } from '@gladoffice/scene3d-core/anim'
  import type { TimelineState } from './model.svelte'

  /**
   * The keys' context menu: ease, copy, paste, delete. Arrows, Home and End move between
   * entries; Escape and a click elsewhere close it.
   */
  let {
    timeline,
    at,
    onClose,
  }: { timeline: TimelineState; at: { x: number; y: number }; onClose: () => void } = $props()
  const s = $derived(timeline)
  const t = $derived(s.strings)
  let panel = $state<HTMLDivElement>()

  const eases: { ease: Ease; key: 'tlEaseLinear' | 'tlEaseStep' | 'tlEaseSmooth' }[] = [
    { ease: 'linear', key: 'tlEaseLinear' },
    { ease: 'step', key: 'tlEaseStep' },
    { ease: 'smooth', key: 'tlEaseSmooth' },
  ]
  /** the ease every selected key has, if they share one */
  const current = $derived.by(() => {
    const list = new Set(s.selected.map((k) => s.keyOf(k)?.ease))
    return list.size === 1 ? [...list][0] : undefined
  })

  const items = () => [
    ...(panel?.querySelectorAll<HTMLButtonElement>('[role^="menuitem"]:not(:disabled)') ?? []),
  ]

  // at the pointer, inside the window (above it near the bottom)
  $effect(() => {
    if (panel) return menuAt(at)(panel)
  })

  $effect(() => {
    void tick().then(() => items()[0]?.focus())
    const away = (event: PointerEvent) => {
      if (!panel?.contains(event.target as Node)) onClose()
    }
    const timer = setTimeout(() => window.addEventListener('pointerdown', away))
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerdown', away)
    }
  })

  function keydown(event: KeyboardEvent) {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLButtonElement)
    const go = (index: number) => {
      event.preventDefault()
      list[(index + list.length) % list.length]?.focus()
    }
    event.stopPropagation()
    if (event.key === 'ArrowDown') go(i + 1)
    else if (event.key === 'ArrowUp') go(i - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(list.length - 1)
    else if (event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault()
      onClose()
    }
  }

  function run(task: () => unknown) {
    onClose()
    void task()
  }
</script>

<div
  bind:this={panel}
  class="tl-menu"
  role="menu"
  tabindex="-1"
  aria-label={t.tlKeyMenu}
  data-testid="tl-key-menu"
  onkeydown={keydown}
>
  <div class="tl-heading" role="presentation">{t.tlEase}</div>
  {#each eases as e (e.ease)}
    <button
      type="button"
      role="menuitemradio"
      aria-checked={current === e.ease}
      data-ease={e.ease}
      onclick={() => run(() => s.setEase(e.ease))}>{t[e.key]}</button
    >
  {/each}
  <hr />
  <button
    type="button"
    role="menuitem"
    data-testid="tl-copy"
    onclick={() => run(() => s.copyKeys())}>{t.tlCopy}</button
  >
  <button
    type="button"
    role="menuitem"
    disabled={!s.canPaste}
    data-testid="tl-paste"
    onclick={() => run(() => s.pasteKeys())}>{t.tlPaste}</button
  >
  <button
    type="button"
    role="menuitem"
    data-testid="tl-delete"
    onclick={() => run(() => s.deleteKeys())}>{t.tlDelete}</button
  >
</div>

<style>
  .tl-menu {
    position: fixed;
    z-index: 30;
    min-width: 180px;
    padding: 4px;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-menu);
    display: grid;
  }
  .tl-heading {
    padding: 4px 8px 2px;
    font-size: var(--text-xs);
    color: var(--text-muted);
  }
  button {
    padding: 4px 8px 4px 24px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    position: relative;
  }
  button:hover:not(:disabled),
  button:focus-visible {
    background: var(--bg-hover);
    outline: none;
  }
  button:disabled {
    opacity: var(--disabled-opacity);
  }
  button[aria-checked='true']::before {
    content: '';
    position: absolute;
    left: 10px;
    top: 50%;
    width: 6px;
    height: 6px;
    margin-top: -3px;
    background: var(--tl-accent);
    transform: rotate(45deg);
  }
  hr {
    margin: 4px 0;
    border: 0;
    border-top: 1px solid var(--border);
  }
</style>
