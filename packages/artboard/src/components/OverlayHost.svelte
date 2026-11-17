<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { X } from 'lucide'
  import { platformShortcuts } from '@gladoffice/i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { menuAt } from '@gladoffice/ui/menu-position'
  import { t, locale } from '../i18n'
  import { closeContextMenu, finishDialog, overlays, pickInDialog } from './overlays.svelte'
  import IconBtn from './ui/IconBtn.svelte'

  let menuNode = $state<HTMLElement>()
  const pickerId = $props.id()

  const stacked = $derived(
    !!overlays.dialog &&
      (overlays.dialog.choices.length > 2 || overlays.dialog.choices.some((c) => c.hint)),
  )

  /** in a row the primary choice comes last (docs/spec/shell.md, One dialog frame) */
  const choices = $derived(
    overlays.dialog && !stacked
      ? [...overlays.dialog.choices].sort((a, b) => +!!a.primary - +!!b.primary)
      : (overlays.dialog?.choices ?? []),
  )

  $effect(() => {
    if (!overlays.dialog) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        finishDialog(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  /** a press on the choice dialog's backdrop: the dialog itself, outside its box */
  function outside(event: PointerEvent): boolean {
    const node = event.currentTarget as HTMLElement
    if (event.target !== node) return false
    const box = node.getBoundingClientRect()
    return (
      event.clientX < box.left ||
      event.clientX > box.right ||
      event.clientY < box.top ||
      event.clientY > box.bottom
    )
  }

  $effect(() => {
    const menu = overlays.menu
    if (!menu || !menuNode) return
    const onDown = (e: PointerEvent) => {
      if (!menuNode?.contains(e.target as Node)) closeContextMenu()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        closeContextMenu()
      }
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', closeContextMenu)
    window.addEventListener('wheel', closeContextMenu, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', closeContextMenu)
      window.removeEventListener('wheel', closeContextMenu)
    }
  })
</script>

{#if overlays.toast}
  {@const { action } = overlays.toast}
  {#key overlays.toast.id}
    <!-- a manual popover: in the top layer, so it shows over an open modal -->
    <div
      role="status"
      popover="manual"
      {@attach (node) => node.showPopover()}
      class="artboard-toast artboard-pop"
      style:padding-right={action ? '6px' : '16px'}
      style:pointer-events={action ? 'auto' : 'none'}
    >
      <span>{overlays.toast.message}</span>
      {#if action}
        <button
          type="button"
          onclick={() => {
            // `action` derives from the toast: read it before the toast goes
            const run = action.onClick
            overlays.toast = null
            run()
          }}
          class="toast-action"
        >
          {action.label}
        </button>
      {/if}
    </div>
  {/key}
{/if}

{#if overlays.dialog}
  {@const dialog = overlays.dialog}
  <!-- a modal <dialog>: asked from inside an artboard modal (Export, Print), it opens
       above that one and takes the input -->
  <dialog
    role="alertdialog"
    aria-modal="true"
    aria-label={dialog.title}
    class="artboard-choice artboard-pop"
    {@attach (node) => {
      node.showModal()
      // showModal focuses the first control; the default choice takes it back
      node.querySelector<HTMLElement>('[data-primary]')?.focus()
      return () => node.close()
    }}
    oncancel={(e) => {
      e.preventDefault()
      finishDialog(null)
    }}
    onkeydown={(e) => wrapTab(e.currentTarget, e)}
    onpointerdown={(e) => {
      if (outside(e)) finishDialog(null)
    }}
  >
    <div class="choice-head">
      <h2 class="choice-title">{dialog.title}</h2>
      <IconBtn
        small
        class="gladoffice-dialog-close"
        label={t('Close')}
        onclick={() => finishDialog(null)}><Icon icon={X} size={16} /></IconBtn
      >
    </div>
    {#if dialog.message}
      <p class="choice-message">
        {dialog.message}
      </p>
    {/if}
    <div class="choices" class:stacked>
      {#each choices as c, i (c.id)}
        {#if dialog.picker && dialog.picker.before === c.id}
          {@const picker = dialog.picker}
          {#if i > 0}
            <div class="separator" role="separator"></div>
          {/if}
          <div class="dialog-picker" data-dialog-picker>
            {#if picker.options.length > 1}
              <label for={pickerId} class="picker-label">{picker.label}</label>
              <!-- its keys are the list's own: Escape still closes the dialog -->
              <select
                id={pickerId}
                value={picker.value}
                onchange={(e) => pickInDialog(e.currentTarget.value)}
                class="picker-select"
              >
                {#each picker.options as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            {:else}
              <span class="picker-label">{picker.label}</span>
              <span class="picker-value">{picker.options[0]?.label}</span>
            {/if}
          </div>
        {/if}
        <button
          type="button"
          data-primary={c.primary || undefined}
          {@attach c.primary && ((node) => node.focus())}
          onclick={() => finishDialog(c.id)}
          class="choice"
          class:stacked
          class:primary={c.primary}
          class:danger={c.danger}
        >
          {c.label}
          {#if c.hint}
            <span class="hint">{c.hint}</span>
          {/if}
        </button>
      {/each}
      {#if stacked}
        <button type="button" onclick={() => finishDialog(null)} class="cancel">
          {t('Cancel')}
        </button>
      {/if}
    </div>
  </dialog>
{/if}

{#if overlays.menu}
  <div
    bind:this={menuNode}
    role="menu"
    tabindex="-1"
    class="artboard-pop menu"
    {@attach menuAt({ x: overlays.menu.x, y: overlays.menu.y })}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each overlays.menu.items as item, i (item === 'divider' ? `d${i}` : 'heading' in item ? `h${i}` : item.label)}
      {#if item === 'divider'}
        <div class="separator"></div>
      {:else if 'heading' in item}
        <div class="menu-heading" data-menu-heading>
          {item.heading}
        </div>
      {:else}
        <button
          type="button"
          role="menuitem"
          disabled={item.disabled}
          onmousedown={(e) => e.preventDefault()}
          onclick={() => {
            closeContextMenu()
            item.onClick()
          }}
          class="menuitem"
          class:danger={item.danger}
        >
          {#if item.hint}
            <span class="item-with-hint" title={item.hint}>
              <span>{item.label}</span>
              <span class="item-hint">{item.hint}</span>
            </span>
          {:else}
            <span>{item.label}</span>
          {/if}
          {#if item.shortcut}
            <span class="shortcut">{platformShortcuts(item.shortcut, locale.current)}</span>
          {/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  /* the browser's popover and dialog boxes, reset to what the editor draws */
  .artboard-toast {
    position: fixed;
    top: auto;
    right: auto;
    bottom: 5rem;
    left: 50%;
    z-index: 100;
    display: flex;
    translate: -50% 0;
    align-items: center;
    gap: 0.75rem;
    margin: 0;
    border: 0;
    overflow: visible;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-scrim) 90%, transparent);
    padding-block: 0.5rem;
    padding-left: 1rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 500;
    color: var(--color-on-scrim);
    box-shadow:
      0 10px 15px -3px var(--ab-black-10),
      0 4px 6px -4px var(--ab-black-10);
  }

  .toast-action {
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-on-scrim) 15%, transparent);
    padding-inline: 0.75rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-on-scrim);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .toast-action:hover {
      background-color: color-mix(in oklab, var(--color-on-scrim) 25%, transparent);
    }
  }

  /* the one dialog frame (docs/spec/shell.md, UI consistency), stated here: the island
     does not load packages/ui/src/dialog-frame.css (ui/Modal-frame.test.ts) */
  .artboard-choice {
    width: calc(100vw - 32px);
    max-width: 420px;
    margin: auto;
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    background: var(--surface);
    color: var(--text);
    box-shadow: var(--shadow-modal-strong);
  }

  .artboard-choice::backdrop {
    background: var(--color-bg-overlay);
  }

  .choice-head {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 16px;
  }

  .choice-title {
    flex: 1;
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 1.3;
  }

  .choice-message {
    font-size: 0.875rem;
    line-height: 1.625;
    white-space: pre-line;
    color: var(--color-ink-500);
  }

  .choices {
    margin-top: 20px;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
  }

  .choices.stacked {
    flex-direction: column;
  }

  .separator {
    margin-block: 0.25rem;
    height: 1px;
    background-color: var(--color-ink-100);
  }

  .dialog-picker {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .picker-label {
    color: var(--color-ink-500);
  }

  .picker-select {
    max-width: 60%;
    min-width: 0;
    cursor: pointer;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.375rem;
    padding-block: 0.25rem;
    font-weight: 500;
    color: var(--color-ink-800);
    outline-style: none;
  }

  .picker-select:focus {
    border-color: var(--color-brand-400);
  }

  .picker-select:focus-visible {
    box-shadow: 0 0 0 2px var(--color-brand-500);
  }

  .picker-value {
    font-weight: 500;
    color: var(--color-ink-800);
  }

  /* a choice: the frame's buttons; the primary filled with the kind colour; danger red */
  .choice {
    min-height: 32px;
    padding: 0 16px;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    background: var(--surface);
    font-weight: 500;
  }

  .choice.stacked {
    padding-block: 6px;
    text-align: left;
  }

  .choice.primary {
    border-color: var(--accent);
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }

  .danger {
    border-color: var(--color-danger-strong);
    color: var(--color-danger);
  }

  .choice:hover {
    background: var(--hover);
  }

  .choice.primary:hover {
    background: var(--accent-dark);
  }

  .choice.primary.danger {
    background: var(--color-danger-strong);
    color: var(--color-on-danger);
  }

  .hint {
    margin-top: 0.125rem;
    display: block;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 400;
    color: var(--color-ink-400);
  }

  .primary .hint {
    color: color-mix(in oklab, var(--color-on-brand) 80%, transparent);
  }

  .primary.danger .hint {
    color: color-mix(in oklab, var(--color-on-danger) 80%, transparent);
  }

  .cancel {
    margin-top: 0.25rem;
    align-self: center;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 500;
    color: var(--color-ink-400);
  }

  @media (hover: hover) {
    .cancel:hover {
      color: var(--color-ink-700);
    }
  }

  /* the suite's menu (docs/spec/shell.md, UI consistency: Menus) */
  .menu {
    position: fixed;
    z-index: 96;
    min-width: 220px;
    border-radius: 8px;
    border: 1px solid var(--ab-border);
    background-color: var(--color-surface);
    padding: 4px;
    box-shadow: var(--ab-shadow-menu);
  }

  .menu-heading {
    padding-inline: 10px;
    padding-top: 0.375rem;
    padding-bottom: 0.25rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .menuitem {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: space-between;
    gap: 1.5rem;
    border-radius: 5px;
    padding: 7px 10px;
    text-align: left;
    font-size: 13px;
    line-height: normal;
    color: var(--color-ink-800);
  }

  .menuitem:disabled {
    pointer-events: none;
  }

  @media (hover: hover) {
    .menuitem:hover {
      background-color: var(--ab-hover);
    }
  }

  .item-with-hint {
    display: flex;
    flex-direction: column;
  }

  .item-hint {
    max-width: 240px;
    font-size: 11px;
    color: var(--color-ink-400);
  }

  .shortcut {
    font-size: 11px;
    color: var(--color-ink-400);
    font-variant-numeric: tabular-nums;
  }
</style>
