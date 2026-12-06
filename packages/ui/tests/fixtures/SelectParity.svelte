<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The same bound select twice (select-parity.test.ts): a native <select> or the shared
     Select, in a form whose input and change listeners log the bound value and the form data
     at the time of each event. -->
<script lang="ts">
  import LazySelect from '../../src/svelte/LazySelect.svelte'
  import Select from '../../src/svelte/Select.svelte'

  type Option = { value: string | number; label: string; disabled?: boolean }
  export type Logged = { type: string; value: unknown; form: [string, string][] }
  export type Handle = {
    value: unknown
    options: Option[]
    disabled: boolean
    readonly form: HTMLFormElement
  }

  let {
    kind,
    options,
    initial,
    name,
    disabled = false,
    log,
    expose,
    reset,
    hideOn,
  }: {
    kind: 'native' | 'own' | 'lazy'
    options: Option[]
    initial: unknown
    name?: string | undefined
    disabled?: boolean
    log: Logged[]
    expose: (handle: Handle) => void
    /** the form's change listener sets the value back to this (an action select: '') */
    reset?: unknown
    /** the control is removed once the value is this */
    hideOn?: string | undefined
  } = $props()

  // svelte-ignore state_referenced_locally
  let value = $state(initial as string | number | undefined)
  // svelte-ignore state_referenced_locally
  let list = $state(options)
  // svelte-ignore state_referenced_locally
  let off = $state(disabled)
  let form: HTMLFormElement | undefined = $state()

  // svelte-ignore state_referenced_locally
  expose({
    get value() {
      return value
    },
    set value(next) {
      value = next as string | number | undefined
    },
    get options() {
      return list
    },
    set options(next) {
      list = next
    },
    get disabled() {
      return off
    },
    set disabled(next) {
      off = next
    },
    get form() {
      return form!
    },
  })

  function record(event: Event): void {
    log.push({
      type: event.type,
      value,
      form: [...new FormData(form)].map(([k, v]) => [k, String(v)]),
    })
    if (reset !== undefined && event.type === 'change') value = reset as typeof value
  }
</script>

<form bind:this={form} oninput={record} onchange={record}>
  {#if hideOn !== undefined && value === hideOn}
    <p>done</p>
  {:else if kind === 'native'}
    <!-- the native reference the shared Select is measured against -->
    <select bind:value {name} disabled={off} aria-label="Fruit">
      {#each list as option, i (i)}
        <option value={option.value} disabled={option.disabled}>{option.label}</option>
      {/each}
    </select>
  {:else if kind === 'lazy'}
    <!-- LazySelect once Select is in: the same Select -->
    <LazySelect bind:value options={list} {name} disabled={off} label="Fruit" />
  {:else}
    <Select bind:value options={list} {name} disabled={off} label="Fruit" />
  {/if}
</form>
