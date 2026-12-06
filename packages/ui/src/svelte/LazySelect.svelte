<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The shared Select for a field an editor shows at its opening (docs/spec/shell.md, UI
     consistency: Selects are our own; MIGRATION-native-controls.md, Fields of an opening): it
     draws the closed Select at once, in the closed-select look the shell loads with its page
     (menu-select.css in apps/web/src/main.ts), and loads Select itself while the page is idle,
     or at the field's first focus, click or key, so the opening never waits for the list code.
     Then Select takes its place, with the same markup: focus stays on it, and a click or an
     opening key given before it was in opens its list. Props, binding, events and `focus()`
     are Select's; list `packages/ui/src/svelte/Select.svelte` in the kind's `likelyAfterOpen`
     (apps/web/src/shell-registry.ts) so it loads while idle and works offline. -->
<script module lang="ts">
  import { lazyPart } from './lazy-part.svelte'

  const select = lazyPart(() => import('./Select.svelte'))

  /** Select itself, loaded now (a test, or a host that knows the field is about to be used) */
  export const loadSelect = (): Promise<unknown> => select.load()

  /** loads Select once the page is idle: the fields of an opening are shown long before use */
  function whenIdle(): void {
    const load = (): void => void select.load().catch(() => {})
    if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 3000 })
    else setTimeout(load, 200)
  }

  /** keys that open a closed Select's list */
  const OPENING_KEYS = new Set(['ArrowDown', 'ArrowUp', 'Enter', ' ', 'Home', 'End'])
</script>

<script lang="ts" generics="T extends string | number">
  import { tick, type ComponentProps } from 'svelte'
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import { CARET_SVG } from '../caret'
  import type SelectComponent from './Select.svelte'

  type Props = ComponentProps<typeof SelectComponent<T>>

  let {
    value = $bindable(),
    options,
    label,
    labelledby,
    id,
    name,
    disabled = false,
    action = false,
    class: className = '',
    oninput,
    onchange,
    ...rest
  }: Props = $props()

  let inner: { focus(options?: FocusOptions): void } | undefined = $state()
  let host: HTMLElement | undefined = $state()
  /** a click or an opening key came before Select was in */
  let openOnLoad = false

  $effect(whenIdle)

  // as Select (and a bound native select): an undefined value takes the first enabled option
  $effect.pre(() => {
    if (value !== undefined) return
    const first = options.find((option) => !option.disabled)
    if (first) value = first.value
  })

  const chosen = $derived(options.findIndex((option) => option.value === value))
  const sent = $derived(chosen >= 0 && !options[chosen]!.disabled && !disabled)

  const trigger = (): HTMLButtonElement | null | undefined =>
    host?.querySelector<HTMLButtonElement>('[role="combobox"]')

  /** the drawn field until Select is in: its focus, click and opening keys load it */
  function early(button: HTMLButtonElement): () => void {
    const ask = (event: Event): void => {
      event.preventDefault()
      openOnLoad = true
      select.need()
    }
    const key = (event: KeyboardEvent): void => {
      if (OPENING_KEYS.has(event.key) || (event.altKey && event.key === 'ArrowDown')) ask(event)
    }
    const focus = (): void => void select.need()
    button.addEventListener('click', ask)
    button.addEventListener('keydown', key)
    button.addEventListener('focus', focus)
    return () => {
      button.removeEventListener('click', ask)
      button.removeEventListener('keydown', key)
      button.removeEventListener('focus', focus)
    }
  }

  // Select replaces the drawn field: focus moves along, and an early click opens the list
  let hadFocus = false
  $effect.pre(() => {
    if (!select.component) return
    const button = trigger()
    hadFocus = !!button && button === button.ownerDocument.activeElement
  })
  $effect(() => {
    if (!select.component) return
    const open = openOnLoad
    openOnLoad = false
    const focus = hadFocus
    void tick().then(() => {
      if (focus || open) inner?.focus()
      if (open && !disabled) trigger()?.click()
    })
  })

  /** focuses the field, as `select.focus()` (`bind:this` on the LazySelect) */
  export function focus(options?: FocusOptions): void {
    if (inner) inner.focus(options)
    else trigger()?.focus(options)
  }
</script>

<span class="gladoffice-select-host" bind:this={host}>
  {#if select.component}
    {@const Select = select.component}
    <Select
      bind:this={inner}
      bind:value
      {options}
      {label}
      {labelledby}
      {id}
      {name}
      {disabled}
      {action}
      class={className}
      {oninput}
      {onchange}
      {...rest}
    />
  {:else}
    {@const named = label ?? (rest['aria-label'] as string | undefined)}
    {@const labelledBy = labelledby ?? (rest['aria-labelledby'] as string | undefined)}
    <div class="menu-select gladoffice-select">
      <button
        {id}
        type="button"
        class={className}
        role="combobox"
        data-picker="true"
        aria-label={labelledBy ? undefined : named}
        aria-labelledby={labelledBy}
        aria-haspopup="listbox"
        aria-expanded="false"
        {disabled}
        {...rest}
        value={chosen >= 0 ? String(value) : ''}
        {@attach early}
      >
        <span class="menu-select-value">{options[chosen]?.label ?? ''}</span>
        {@html trustedHtml(CARET_SVG)}
      </button>
    </div>
    {#if name}<input type="hidden" {name} value={sent ? String(value) : ''} disabled={!sent} />{/if}
  {/if}
</span>

<style>
  .gladoffice-select-host {
    display: contents;
  }
</style>
