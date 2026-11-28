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

  // writable: a half-typed value stays until the colour itself changes
  let text = $derived(shown(color))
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
    text = clean(event.currentTarget.value)
    // drop typed characters that are not hex digits
    if (event.currentTarget.value !== `#${text}`) event.currentTarget.value = `#${text}`
    if (valid(text)) onChange(`#${text}`)
  }}
  onblur={() => {
    if (!valid(text)) text = shown(color)
  }}
/>
