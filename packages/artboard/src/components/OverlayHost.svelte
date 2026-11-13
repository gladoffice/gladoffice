<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. Modified by GladOffice. -->
<script lang="ts">
  import { platformShortcuts } from '@gladoffice/i18n'
  import { wrapTab } from '@gladoffice/ui/dialog-tab'
  import { t, locale } from '../i18n'
  import { closeContextMenu, finishDialog, overlays, pickInDialog } from './overlays.svelte'

  let menuNode = $state<HTMLElement>()
  const pickerId = $props.id()
  let menuPos = $state({ left: 0, top: 0 })

  const stacked = $derived(
    !!overlays.dialog &&
      (overlays.dialog.choices.length > 2 || overlays.dialog.choices.some((c) => c.hint)),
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
    const r = menuNode.getBoundingClientRect()
    menuPos = {
      left: Math.max(8, Math.min(menu.x, window.innerWidth - r.width - 8)),
      top: Math.max(8, Math.min(menu.y, window.innerHeight - r.height - 8)),
    }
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
      class="artboard-toast artboard-pop fixed bottom-20 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-3 rounded-full bg-scrim/90 py-2 pl-4 text-sm font-medium text-on-scrim shadow-lg"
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
          class="rounded-full bg-on-scrim/15 px-3 py-1 text-xs font-semibold text-on-scrim transition-colors hover:bg-on-scrim/25"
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
    class="artboard-choice artboard-pop rounded-2xl bg-surface p-5 shadow-2xl"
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
    <h2 class="text-base font-bold text-ink-900">{dialog.title}</h2>
    {#if dialog.message}
      <p class="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-500">
        {dialog.message}
      </p>
    {/if}
    <div class="mt-5 flex gap-2 {stacked ? 'flex-col' : 'justify-end'}">
      {#each dialog.choices as c, i (c.id)}
        {#if dialog.picker && dialog.picker.before === c.id}
          {@const picker = dialog.picker}
          {#if i > 0}
            <div class="my-1 h-px bg-ink-100" role="separator"></div>
          {/if}
          <div class="flex items-center justify-between gap-3 text-sm" data-dialog-picker>
            {#if picker.options.length > 1}
              <label for={pickerId} class="text-ink-500">{picker.label}</label>
              <!-- its keys are the list's own: Escape still closes the dialog -->
              <select
                id={pickerId}
                value={picker.value}
                onchange={(e) => pickInDialog(e.currentTarget.value)}
                class="min-w-0 max-w-[60%] cursor-pointer rounded-md border border-ink-200 bg-surface px-1.5 py-1 font-medium text-ink-800 outline-none focus:border-brand-400 focus-visible:ring-2 focus-visible:ring-brand-500"
              >
                {#each picker.options as option (option.value)}
                  <option value={option.value}>{option.label}</option>
                {/each}
              </select>
            {:else}
              <span class="text-ink-500">{picker.label}</span>
              <span class="font-medium text-ink-800">{picker.options[0]?.label}</span>
            {/if}
          </div>
        {/if}
        <button
          type="button"
          data-primary={c.primary || undefined}
          {@attach c.primary && ((node) => node.focus())}
          onclick={() => finishDialog(c.id)}
          class="rounded-xl px-4 py-2 text-sm font-semibold transition-colors {stacked
            ? 'text-left'
            : ''} {c.primary
            ? c.danger
              ? 'bg-danger-strong text-on-danger hover:bg-danger-strong/90'
              : 'bg-brand-600 text-on-brand hover:bg-brand-700'
            : c.danger
              ? 'border border-danger/40 text-danger hover:bg-danger/5'
              : 'border border-ink-200 text-ink-700 hover:bg-ink-50'}"
        >
          {c.label}
          {#if c.hint}
            <span
              class="mt-0.5 block text-xs font-normal {c.primary
                ? c.danger
                  ? 'text-on-danger/80'
                  : 'text-on-brand/80'
                : 'text-ink-400'}">{c.hint}</span
            >
          {/if}
        </button>
      {/each}
      {#if stacked}
        <button
          type="button"
          onclick={() => finishDialog(null)}
          class="mt-1 self-center text-xs font-medium text-ink-400 hover:text-ink-700"
        >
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
    class="artboard-pop fixed z-[96] min-w-[220px] rounded-xl border border-ink-100 bg-surface py-1 shadow-[0_12px_40px_-8px_rgba(31,35,45,0.35)]"
    style:left="{menuPos.left}px"
    style:top="{menuPos.top}px"
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each overlays.menu.items as item, i (item === 'divider' ? `d${i}` : 'heading' in item ? `h${i}` : item.label)}
      {#if item === 'divider'}
        <div class="my-1 h-px bg-ink-100"></div>
      {:else if 'heading' in item}
        <div
          class="px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400"
          data-menu-heading
        >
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
          class="flex w-full items-center justify-between gap-6 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-ink-50 disabled:pointer-events-none {item.danger
            ? 'text-danger'
            : 'text-ink-800'}"
        >
          {#if item.hint}
            <span class="flex flex-col" title={item.hint}>
              <span>{item.label}</span>
              <span class="max-w-[240px] text-[11px] text-ink-400">{item.hint}</span>
            </span>
          {:else}
            <span>{item.label}</span>
          {/if}
          {#if item.shortcut}
            <span class="text-[11px] tabular-nums text-ink-400"
              >{platformShortcuts(item.shortcut, locale.current)}</span
            >
          {/if}
        </button>
      {/if}
    {/each}
  </div>
{/if}

<style>
  /* the browser's popover and dialog boxes, reset to what the editor draws */
  .artboard-toast {
    top: auto;
    right: auto;
    margin: 0;
    border: 0;
    overflow: visible;
  }
  .artboard-choice {
    width: calc(100vw - 32px);
    max-width: 420px;
    margin: auto;
    border: 0;
    color: inherit;
  }
  .artboard-choice::backdrop {
    background-color: color-mix(in oklab, var(--color-scrim) 40%, transparent);
  }
</style>
