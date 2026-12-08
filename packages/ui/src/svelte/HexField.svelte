<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE. -->
<!-- The colour pickers' hex field (docs/spec/architecture.md, Colour picker core): #rgb,
     #rgba, #rrggbb or #rrggbbaa; valid input applies as you type, other characters are
     dropped, and leaving it half typed shows the colour again. Unstyled: the editor styles it. -->
<script lang="ts">
  import { formatColor, parseColor } from '../color'

  let {
    color,
    label,
    class: className = '',
    onChange,
    onStart,
    ...rest
  }: {
    /** any CSS colour `parseColor` reads */
    color: string
    /** the field's accessible name */
    label: string
    class?: string
    /** `#` and the digits as typed */
    onChange: (hex: string) => void
    /** typing begins (one undo step for the editors) */
    onStart?: (() => void) | undefined
    /** other attributes for the input, such as an editor's `data-command` */
    [attribute: `data-${string}`]: string | undefined
  } = $props()

  const clean = (value: string) => value.replace(/[^0-9a-f]+/gi, '').slice(0, 8)
  const valid = (digits: string) => [3, 4, 6, 8].includes(digits.length)
  const shown = (value: string) => {
    const parsed = parseColor(value)
    return parsed ? clean(formatColor(parsed)) : clean(value)
  }

  // what the user types stays as typed until the field loses focus: the colour fed back for
  // `#123` would otherwise expand to `#112233` under the caret while `#123456` is typed
  let typed: string | null = $state(null)
  const text = $derived(typed ?? shown(color))
</script>

<input
  {...rest}
  class={className}
  value="#{text}"
  aria-label={label}
  spellcheck="false"
  autocomplete="off"
  onfocus={() => onStart?.()}
  oninput={(event) => {
    const digits = clean(event.currentTarget.value)
    typed = digits
    // drop typed characters that are not hex digits
    if (event.currentTarget.value !== `#${digits}`) event.currentTarget.value = `#${digits}`
    if (valid(digits)) onChange(`#${digits}`)
  }}
  onblur={() => (typed = null)}
/>
