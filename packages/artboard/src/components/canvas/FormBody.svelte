<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { fontStack } from '@gladoffice/fonts/fallback'
  import type { FormControlElement } from '../../types'

  let { el }: { el: FormControlElement } = $props()
  const id = $derived(`form-${el.id}`)
  const toggle = $derived(el.control === 'checkbox' || el.control === 'radio')
  const fieldStyle = $derived(
    `border-radius:${el.radius}px;box-sizing:border-box;display:block;min-width:0;min-height:0;width:100%;height:100%;flex:1;margin:0;` +
      `padding:.5em .65em;font:inherit;color:inherit;background-color:${el.fill};` +
      `border:${el.strokeWidth}px solid ${el.stroke};` +
      `line-height:1.25;resize:none`,
  )
</script>

<!-- The design is selectable as one element; only an exported page accepts form input. -->
<div
  class="artboard-form"
  inert
  style:width="100%"
  style:height="100%"
  style:pointer-events="none"
  style:font-family={fontStack(el.fontFamily)}
  style:font-size="{el.fontSize}px"
  style:font-weight={el.fontWeight}
  style:line-height="1.25"
  style:color={el.color}
>
  {#if el.control === 'button'}
    <button {id} type="button" name={el.fieldName} value={el.value} style={fieldStyle}
      >{el.label}</button
    >
  {:else}
    <label
      for={id}
      style="display:flex;width:100%;height:100%;gap:.35em;{toggle
        ? 'align-items:center'
        : 'flex-direction:column'}"
    >
      {#if toggle}
        <input
          {id}
          type={el.control}
          name={el.fieldName}
          value={el.value}
          checked={el.checked}
          style="appearance:auto;accent-color:{el.color};width:1em;height:1em;flex-shrink:0;margin:0"
        />
        <span>{el.label}</span>
      {:else}
        <span style="flex-shrink:0">{el.label}</span>
        {#if el.control === 'textarea'}
          <textarea
            {id}
            name={el.fieldName}
            placeholder={el.placeholder}
            value={el.value}
            style={fieldStyle}></textarea>
        {:else if el.control === 'select'}
          <select
            {id}
            name={el.fieldName}
            value={el.options.includes(el.value) ? el.value : el.options[0]}
            style={fieldStyle}
          >
            {#each el.options as option, i (i)}<option value={option}>{option}</option>{/each}
          </select>
        {:else}
          <input
            {id}
            type={el.control}
            name={el.fieldName}
            placeholder={el.placeholder}
            value={el.value}
            step={el.control === 'number' ? el.step : undefined}
            style={fieldStyle}
          />
        {/if}
      {/if}
    </label>
  {/if}
</div>

<style>
  input[type='number']::-webkit-inner-spin-button {
    opacity: 1;
  }
</style>
